import type {
  Clock,
  EventFactory,
  EventPublisher,
  IdGenerator,
  TransactionManager,
} from '../../shared-kernel/public-api';
import { ConflictError, ValidationError } from '../../shared-kernel/public-api';
import { assertAcceptablePassword } from '../domain/password-policy';
import { normalizeEmail } from '../domain/user';
import { generateOpaqueToken } from '../domain/tokens';
import type { IdentityRepository, PasswordHasher } from './ports';
import { EMAIL_VERIFICATION_REQUESTED } from './send-email-verification';

export const USER_REGISTERED = 'UserRegistered.v1';

/** Cria a conta (role PATIENT no autocadastro — profissional entra por seed/convite, F1.4). */
export class Register {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly publisher: EventPublisher,
    private readonly events: EventFactory,
    /** TTL do token de verificação de e-mail (F1.2) — envio é atômico com o cadastro. */
    private readonly emailVerificationTtlMs: number,
  ) {}

  async execute(input: {
    name: string;
    email: string;
    password: string;
  }): Promise<{ userId: string }> {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 120) {
      throw new ValidationError('INVALID_NAME', 'Informe o nome completo (2 a 120 caracteres).');
    }
    const email = normalizeEmail(input.email);
    assertAcceptablePassword(input.password);

    return this.txm.run(async () => {
      const now = this.clock.now();
      const userId = this.ids.next();
      const inserted = await this.repo.insertUser({
        id: userId,
        email,
        name,
        role: 'PATIENT',
        status: 'ACTIVE',
        emailVerifiedAt: null,
        failedAttempts: 0,
        lockedUntil: null,
        mustChangePassword: false,
        passwordHash: await this.hasher.hash(input.password),
        passwordChangedAt: now,
        now,
      });
      if (!inserted) {
        throw new ConflictError('EMAIL_ALREADY_REGISTERED', 'Já existe uma conta com este e-mail.');
      }

      // F1.2: token de verificação + evento na MESMA transação (conta criada ⇒ e-mail garantido).
      const token = generateOpaqueToken();
      await this.repo.insertEmailVerificationToken(userId, {
        id: this.ids.next(),
        tokenHash: token.hash,
        expiresAt: new Date(now.getTime() + this.emailVerificationTtlMs),
      });
      await this.publisher.publish([
        this.events.create(USER_REGISTERED, { userId }),
        this.events.create(
          EMAIL_VERIFICATION_REQUESTED,
          { userId, verificationToken: token.value },
          { tenantId: null },
        ),
      ]);
      return { userId };
    });
  }
}
