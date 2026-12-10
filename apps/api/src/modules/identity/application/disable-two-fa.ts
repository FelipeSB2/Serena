import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import type { IdentityRepository, PasswordHasher, TotpSecretBox } from './ports';
import { verifyTwoFaCode } from './two-fa-code-verify';

/**
 * Desativação do 2FA (F1.3): exige reconfirmação de DOIS fatores — senha + código
 * (TOTP ou recuperação) — para que uma sessão roubada sozinha não consiga desligar.
 * Limpa tudo atomicamente: secret, enabled_at, codes de recuperação e challenges.
 */
export class DisableTwoFa {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly hasher: PasswordHasher,
    private readonly box: TotpSecretBox,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: { userId: string; password: string; code: string }): Promise<void> {
    return this.txm.run(async () => {
      const now = this.clock.now();
      const user = await this.repo.findById(input.userId);
      if (!user) throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Credenciais inválidas.');

      const passwordOk = await this.hasher.verify(user.passwordHash, input.password);
      if (!passwordOk) {
        // Mesma resposta do login — não revela detalhe do que falhou.
        throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Credenciais inválidas.');
      }

      const totp = await this.repo.getTotpAuth(input.userId);
      if (!totp?.enabledAt) {
        throw new RuleViolationError('TOTP_NOT_ENABLED', '2FA não está ativo nesta conta.');
      }

      await verifyTwoFaCode(
        { repo: this.repo, box: this.box },
        { userId: input.userId, code: input.code, secretEnc: totp.secretEnc, now },
      );

      await this.repo.clearTotp(input.userId, now);
    });
  }
}
