import type { Clock, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError } from '../../shared-kernel/public-api';
import { base32Encode, otpauthUrl } from '../domain/totp';
import { randomBytes } from 'node:crypto';
import type { IdentityRepository, TotpSecretBox } from './ports';

export interface TotpSetupResult {
  /** Secret Base32 (32 chars) para digitação manual. Exibido uma única vez. */
  secret: string;
  /** `otpauth://totp/...` — o front renderiza o QR a partir daqui. */
  otpauthUrl: string;
}

/**
 * Passo 1 do enrolment 2FA (F1.3): gera secret novo (20 bytes ⇒ Base32), grava-o
 * CIFRADO como pendente e devolve os dados de configuração do app autenticador.
 * Repetir o setup substitui a pendência anterior (a antiga deixa de valer).
 * O 2FA só fica ativo no `ActivateTwoFa` (confirmação com código).
 */
export class StartTwoFaSetup {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly box: TotpSecretBox,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
    private readonly issuer: string,
  ) {}

  async execute(userId: string): Promise<TotpSetupResult> {
    return this.txm.run(async () => {
      const state = await this.repo.getTotpAuth(userId);
      if (!state) throw new RuleViolationError('TOTP_SETUP_MISSING', '2FA não disponível.');
      if (state.enabledAt) {
        throw new RuleViolationError(
          'TOTP_ALREADY_ENABLED',
          '2FA já está ativo — desative antes de reconfigurar.',
        );
      }

      const secret = randomBytes(20); // 20 bytes = 160 bits = 32 chars Base32
      const secretBase32 = base32Encode(secret);
      const enc = await this.repo.getContactEmail(userId);
      await this.repo.savePendingTotpSecret(userId, this.box.seal(secretBase32), this.clock.now());

      const account = enc ?? 'conta';
      return {
        secret: secretBase32,
        otpauthUrl: otpauthUrl({ issuer: this.issuer, account, secretBase32 }),
      };
    });
  }
}
