import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import type { Actor, Role } from '../domain/role';
import { generateOpaqueToken, sha256Hex } from '../domain/tokens';
import type { IdentityRepository, IssuedSession, TenantDirectory } from './ports';

export interface SessionConfig {
  accessTtlMs: number;
  refreshTtlMs: number;
}

export interface SessionContext {
  userAgent?: string;
  ip?: string;
}

/**
 * Ciclo de vida das sessões opacas (ADR-0005): criação no login, rotação no refresh
 * (os DOIS tokens trocam de valor na mesma linha), resolução do access token em
 * `Actor` e revogação no logout/troca de senha.
 */
export class SessionService {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly config: SessionConfig,
    /** Porta p/ professionals (D-F1.4-5): opcional — null em testes unitários/sem tenant. */
    private readonly tenants?: TenantDirectory | null,
  ) {}

  /** Emite uma nova sessão. Deve ser chamado DENTRO da transação do login. */
  async issue(user: { id: string }, context: SessionContext = {}): Promise<IssuedSession> {
    const now = this.clock.now();
    const sessionId = this.ids.next();
    const access = generateOpaqueToken();
    const refresh = generateOpaqueToken();
    const accessExpiresAt = new Date(now.getTime() + this.config.accessTtlMs);
    const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTtlMs);
    await this.repo.createSession({
      id: sessionId,
      userId: user.id,
      accessTokenHash: access.hash,
      accessExpiresAt,
      refreshTokenHash: refresh.hash,
      refreshExpiresAt,
      createdAt: now,
      userAgent: context.userAgent?.slice(0, 200) ?? null,
      createdIp: context.ip ?? null,
    });
    return {
      sessionId,
      accessToken: access.value,
      accessExpiresAt,
      refreshToken: refresh.value,
      refreshExpiresAt,
    };
  }

  /**
   * Rotação (refresh): valida o refresh token, gera um novo PAR e atualiza a MESMA
   * linha da sessão. Retorna null quando o refresh é inválido, expirado, revogado
   * ou o usuário foi desativado. Roda na própria transação se nenhuma estiver ativa.
   */
  async rotate(
    refreshToken: string,
  ): Promise<{ session: IssuedSession; userId: string; role: Role } | null> {
    return this.txm.run(async () => {
      const found = await this.repo.findSessionByRefreshToken(sha256Hex(refreshToken));
      if (!found) return null;
      const user = await this.repo.findById(found.userId);
      if (!user || user.status !== 'ACTIVE') return null;

      const now = this.clock.now();
      const access = generateOpaqueToken();
      const refresh = generateOpaqueToken();
      const accessExpiresAt = new Date(now.getTime() + this.config.accessTtlMs);
      const refreshExpiresAt = new Date(now.getTime() + this.config.refreshTtlMs);
      await this.repo.rotateSessionTokens(found.id, {
        accessTokenHash: access.hash,
        accessExpiresAt,
        refreshTokenHash: refresh.hash,
        refreshExpiresAt,
        now,
      });
      return {
        session: {
          sessionId: found.id,
          accessToken: access.value,
          accessExpiresAt,
          refreshToken: refresh.value,
          refreshExpiresAt,
        },
        userId: user.id,
        role: user.role,
      };
    });
  }

  /** Resolve o access token em um Actor; null quando inválido/expirado/revogado/desativado. */
  async resolveActor(accessToken: string): Promise<Actor | null> {
    return this.txm.run(async () => {
      const found = await this.repo.findSessionByAccessToken(sha256Hex(accessToken));
      if (!found) return null;
      const user = await this.repo.findById(found.userId);
      if (!user || user.status !== 'ACTIVE') return null;
      await this.repo.touchSession(found.id, this.clock.now());
      // P-07 fechado (F1.4): o tenant vem da porta estrutural, nunca do token/req.
      const professionalId = this.tenants
        ? await this.tenants.getProfessionalIdForUser(user.id)
        : null;
      return {
        userId: user.id,
        role: user.role,
        professionalId,
        sessionId: found.id,
      } satisfies Actor;
    });
  }

  /** Revoga a sessão do access token informado. Idempotente (no-op se não resolver). */
  async revokeByAccessToken(accessToken: string): Promise<void> {
    await this.txm.run(async () => {
      const found = await this.repo.findSessionByAccessToken(sha256Hex(accessToken));
      if (found) await this.repo.revokeSession(found.id, this.clock.now());
    });
  }
}
