import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { UnauthenticatedError } from '../../shared-kernel/public-api';
import { assertAcceptablePassword } from '../domain/password-policy';
import { sha256Hex } from '../domain/tokens';
import type { PasswordHasher, IdentityRepository } from './ports';

/**
 * Consome o token de recuperação (uso único), troca a senha e revoga TODAS as sessões
 * do usuário (ADR-0005 §6). Distinção de código entre token inválido e expirado é
 * intencional: quem possui um token válido-legítimo merece saber por que falhou.
 */
export class ResetPassword {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: { token: string; newPassword: string }): Promise<void> {
    assertAcceptablePassword(input.newPassword);
    const tokenHash = sha256Hex(input.token);

    await this.txm.run(async () => {
      const consumed = await this.repo.consumeResetToken(tokenHash, this.clock.now());
      if (!consumed.ok) {
        const code = consumed.reason === 'EXPIRED' ? 'RESET_TOKEN_EXPIRED' : 'RESET_TOKEN_INVALID';
        throw new UnauthenticatedError(code, 'Link de redefinição inválido ou expirado.');
      }
      const now = this.clock.now();
      await this.repo.updatePassword(
        consumed.userId,
        await this.hasher.hash(input.newPassword),
        now,
      );
      await this.repo.revokeAllSessions(consumed.userId, now);
    });
  }
}
