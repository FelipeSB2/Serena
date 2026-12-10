import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { UnauthenticatedError } from '../../shared-kernel/public-api';
import { sha256Hex } from '../domain/tokens';
import type { IdentityRepository } from './ports';

/**
 * Consome o token de verificação de e-mail (uso único) e marca `email_verified_at`.
 * Distinção de código entre token inválido e expirado é intencional (mesma racional
 * do reset: quem possui um link legítimo merece saber por que falhou — plano F1.2 §3).
 */
export class VerifyEmail {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: { token: string }): Promise<void> {
    const tokenHash = sha256Hex(input.token);
    await this.txm.run(async () => {
      const consumed = await this.repo.consumeEmailVerificationToken(tokenHash, this.clock.now());
      if (!consumed.ok) {
        const code =
          consumed.reason === 'EXPIRED'
            ? 'EMAIL_VERIFY_TOKEN_EXPIRED'
            : 'EMAIL_VERIFY_TOKEN_INVALID';
        throw new UnauthenticatedError(code, 'Link de verificação inválido ou expirado.');
      }
      await this.repo.markEmailVerified(consumed.userId, this.clock.now());
    });
  }
}
