import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { lockDurationFor } from '../domain/lockout-policy';
import { normalizeEmail } from '../domain/user';
import { generateOpaqueToken } from '../domain/tokens';
import type { PasswordHasher, IdentityRepository, IssuedSession } from './ports';
import type { SessionService, SessionContext } from './session';

/** Login em duas etapas (F1.3): sessão imediata OU desafio TOTP quando o 2FA está ativo. */
export type LoginResult =
  | { kind: 'session'; session: IssuedSession; userId: string; role: string; name: string }
  | { kind: 'totp-challenge'; challengeToken: string }
  | { kind: 'forced-password-change'; changeToken: string };

/**
 * Login com bloqueio progressivo por conta e resposta indistinguível para e-mail inexistente.
 * Contas com 2FA ativo não recebem sessão aqui: recebem um `challengeToken` opaco de
 * uso único (TTL curto) que o `CompleteTwoFaChallenge` troca pela sessão (D-F1.3-4).
 *
 * Nota transacional: a leitura e a verificação argon2 ficam FORA de transação (não seguram
 * conexão durante o hash); a gravação do contador de falhas acontece em transação PRÓPRIA —
 * ela precisa sobreviver ao erro que a origina (um `throw` dentro da mesma transação faria
 * rollback do contador, anulando o bloqueio). O caminho de sucesso (zerar contador + emitir
 * sessão ou challenge) é atômico em uma única transação.
 */
export class Login {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly sessions: SessionService,
    private readonly ids: IdGenerator,
    private readonly totpChallengeTtlMs: number,
    private readonly initialChangeTtlMs: number,
  ) {}

  async execute(
    input: { email: string; password: string },
    context: SessionContext = {},
  ): Promise<LoginResult> {
    const user = await this.repo.findByEmail(normalizeEmail(input.email));

    // Mesmo caminho para e-mail inexistente: hash dummy + erro idêntico (timing).
    const hash = user?.passwordHash ?? (await this.hasher.dummyHash());
    const passwordOk = await this.hasher.verify(hash, input.password);

    if (!user || !passwordOk) {
      if (user) {
        const failedAttempts = await this.txm.run(() => this.repo.incrementFailedLogin(user.id));
        const lockMs = lockDurationFor(failedAttempts);
        if (lockMs !== null) {
          const lockedUntil = new Date(this.clock.now().getTime() + lockMs);
          await this.txm.run(() => this.repo.setLockUntil(user.id, lockedUntil));
        }
      }
      throw new UnauthenticatedError('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > this.clock.now().getTime()) {
      throw new RuleViolationError('ACCOUNT_LOCKED', 'Conta temporariamente bloqueada.', {
        retryAfter: user.lockedUntil.toISOString(),
      });
    }
    if (user.status !== 'ACTIVE') {
      throw new UnauthenticatedError('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }

    // F1.4: senha inicial de seed/convite — troca OBRIGATÓRIA antes de qualquer sessão
    // ou desafio 2FA (ordem da D-F1.4-7). Token opaco, uso único, TTL curto.
    if (user.mustChangePassword) {
      const token = generateOpaqueToken();
      const now = this.clock.now();
      await this.txm.run(async () => {
        await this.repo.registerSuccessfulLogin(user.id);
        await this.repo.insertInitialChangeToken(user.id, {
          id: this.ids.next(),
          tokenHash: token.hash,
          expiresAt: new Date(now.getTime() + this.initialChangeTtlMs),
        });
      });
      return { kind: 'forced-password-change', changeToken: token.value };
    }

    const totp = await this.repo.getTotpAuth(user.id);
    if (totp?.enabledAt) {
      // 2FA ativo: nenhum cookie é emitido aqui; o desafio vale por TTL curto e uso único.
      const token = generateOpaqueToken();
      const now = this.clock.now();
      await this.txm.run(() =>
        this.repo.insertTotpChallenge({
          id: this.ids.next(),
          userId: user.id,
          tokenHash: token.hash,
          expiresAt: new Date(now.getTime() + this.totpChallengeTtlMs),
          createdAt: now,
        }),
      );
      return { kind: 'totp-challenge', challengeToken: token.value };
    }

    return this.txm.run(async () => {
      await this.repo.registerSuccessfulLogin(user.id);
      const session = await this.sessions.issue({ id: user.id }, context);
      return { kind: 'session', session, userId: user.id, role: user.role, name: user.name };
    });
  }
}
