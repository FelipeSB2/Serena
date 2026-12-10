import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { UnauthenticatedError } from '../../shared-kernel/public-api';
import { assertAcceptablePassword } from '../domain/password-policy';
import type { PasswordHasher, IdentityRepository } from './ports';

/**
 * Troca de senha autenticada: exige a senha atual, atualiza o hash e revoga TODAS as
 * OUTRAS sessões (a corrente continua vália — UX; ADR-0005).
 */
export class ChangePassword {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: {
    userId: string;
    currentSessionId: string;
    currentPassword: string;
    newPassword: string;
  }): Promise<void> {
    assertAcceptablePassword(input.newPassword);

    await this.txm.run(async () => {
      const user = await this.repo.findById(input.userId);
      if (!user) throw new UnauthenticatedError('UNAUTHENTICATED', 'Autenticação necessária.');

      const ok = await this.hasher.verify(user.passwordHash, input.currentPassword);
      if (!ok) {
        throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Senha atual incorreta.');
      }

      const now = this.clock.now();
      await this.repo.updatePassword(user.id, await this.hasher.hash(input.newPassword), now);
      await this.repo.revokeAllSessionsExcept(user.id, input.currentSessionId, now);
    });
  }
}
