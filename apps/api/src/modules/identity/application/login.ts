import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { lockDurationFor } from '../domain/lockout-policy';
import { normalizeEmail } from '../domain/user';
import type { PasswordHasher, IdentityRepository, IssuedSession } from './ports';
import type { SessionService, SessionContext } from './session';

/**
 * Login com bloqueio progressivo por conta e resposta indistinguível para e-mail inexistente.
 *
 * Nota transacional: a leitura e a verificação argon2 ficam FORA de transação (não seguram
 * conexão durante o hash); a gravação do contador de falhas acontece em transação PRÓPRIA —
 * ela precisa sobreviver ao erro que a origina (um `throw` dentro da mesma transação faria
 * rollback do contador, anulando o bloqueio). O caminho de sucesso (zerar contador + emitir
 * sessão) é atômico em uma única transação.
 */
export class Login {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly sessions: SessionService,
  ) {}

  async execute(
    input: { email: string; password: string },
    context: SessionContext = {},
  ): Promise<IssuedSession & { userId: string; role: string; name: string }> {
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

    return this.txm.run(async () => {
      await this.repo.registerSuccessfulLogin(user.id);
      const session = await this.sessions.issue({ id: user.id }, context);
      return { ...session, userId: user.id, role: user.role, name: user.name };
    });
  }
}
