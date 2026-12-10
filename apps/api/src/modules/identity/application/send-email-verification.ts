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

export const EMAIL_VERIFICATION_REQUESTED = 'EmailVerificationRequested.v1';

export interface SendEmailVerificationDeps {
  repo: IdentityRepository;
  ids: IdGenerator;
  clock: Clock;
  txm: TransactionManager;
  publisher: EventPublisher;
  events: EventFactory;
  verificationTokenTtlMs: number;
  /** Cooldown de reenvio por conta (evita e-mail bombing); resposta permanece neutra. */
  resendCooldownMs: number;
}

/**
 * Reenvia o e-mail de verificação. Resposta SEMPRE neutra (não revela se o e-mail
 * existe nem se já está verificado). No-op para: conta inexistente/DESABILITADA,
 * e-mail já verificado, cooldown ativo — espelha `RequestPasswordReset` (F1.2 §3).
 */
export class SendEmailVerification {
  constructor(private readonly deps: SendEmailVerificationDeps) {}

  async execute(input: { email: string }): Promise<void> {
    const email = normalizeEmail(input.email);
    await this.deps.txm.run(async () => {
      const user = await this.deps.repo.findByEmail(email);
      if (!user || user.status !== 'ACTIVE' || user.emailVerifiedAt) return; // no-op neutro

      const now = this.deps.clock.now();
      const open = await this.deps.repo.findOpenEmailVerificationTokenForUser(user.id);
      if (open && now.getTime() - open.createdAt.getTime() < this.deps.resendCooldownMs) {
        return; // cooldown ativo: não gera novo token nem novo e-mail
      }

      const token = generateOpaqueToken();
      await this.deps.repo.insertEmailVerificationToken(user.id, {
        id: this.deps.ids.next(),
        tokenHash: token.hash,
        expiresAt: new Date(now.getTime() + this.deps.verificationTokenTtlMs),
      });
      await this.deps.publisher.publish([
        this.deps.events.create(
          EMAIL_VERIFICATION_REQUESTED,
          { userId: user.id, verificationToken: token.value },
          { tenantId: null },
        ),
      ]);
    });
  }
}
