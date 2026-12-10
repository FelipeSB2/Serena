import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { normalizeEmail } from '../domain/user';
import { generateOpaqueToken } from '../domain/tokens';
import type { IdentityRepository } from './ports';

export const PASSWORD_RESET_REQUESTED = 'PasswordResetRequested.v1';

export interface RequestPasswordResetDeps {
  repo: IdentityRepository;
  ids: IdGenerator;
  clock: Clock;
  txm: TransactionManager;
  publisher: EventPublisher;
  events: EventFactory;
  resetTokenTtlMs: number;
  /** Cooldown de reenvio por conta (evita e-mail bombing); respostas permanecem neutras. */
  resendCooldownMs: number;
}

/**
 * Solicita redefinição de senha. Resposta SEMPRE neutra (não revela se o e-mail existe).
 * Cria token de uso único (hash no banco) e publica o evento para o e-mail — o token
 * bruto viaja no payload do evento (ADR-0005, risco P-05 mitigado por TTL curto).
 */
export class RequestPasswordReset {
  constructor(private readonly deps: RequestPasswordResetDeps) {}

  async execute(input: { email: string }): Promise<void> {
    const email = normalizeEmail(input.email);
    await this.deps.txm.run(async () => {
      const user = await this.deps.repo.findByEmail(email);
      if (!user || user.status !== 'ACTIVE') return; // no-op silencioso (neutro)

      const now = this.deps.clock.now();
      const open = await this.deps.repo.findOpenResetTokenForUser(user.id);
      if (open && now.getTime() - open.createdAt.getTime() < this.deps.resendCooldownMs) {
        return; // cooldown ativo: não gera novo token nem novo e-mail
      }

      const token = generateOpaqueToken();
      await this.deps.repo.insertResetToken(user.id, {
        id: this.deps.ids.next(),
        tokenHash: token.hash,
        expiresAt: new Date(now.getTime() + this.deps.resetTokenTtlMs),
      });
      await this.deps.publisher.publish([
        this.deps.events.create(
          PASSWORD_RESET_REQUESTED,
          { userId: user.id, resetToken: token.value },
          { tenantId: null },
        ),
      ]);
    });
  }
}
