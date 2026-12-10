import type { Clock, IdGenerator, TransactionManager } from '../../shared-kernel/public-api';
import { RuleViolationError, UnauthenticatedError } from '../../shared-kernel/public-api';
import { base32Decode, generateRecoveryCodes, verifyTotp } from '../domain/totp';
import type { IdentityRepository, TotpSecretBox } from './ports';

export interface TotpActivationResult {
  /** Códigos brutos `XXXXX-XXXXX` — exibidos UMA única vez; o banco guarda só o hash. */
  recoveryCodes: string[];
}

/**
 * Passo 2 do enrolment 2FA (F1.3): confirma o código do app autenticador contra o
 * secret pendente, habilita o 2FA e emite o lote inicial de códigos de recuperação.
 * Atômico: habilitação e codes nascem juntos (nada de 2FA ativo sem socorro).
 */
export class ActivateTwoFa {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly box: TotpSecretBox,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly txm: TransactionManager,
  ) {}

  async execute(input: { userId: string; code: string }): Promise<TotpActivationResult> {
    return this.txm.run(async () => {
      const now = this.clock.now();
      const state = await this.repo.getTotpAuth(input.userId);
      if (!state) throw new RuleViolationError('TOTP_SETUP_MISSING', '2FA não disponível.');
      if (state.enabledAt) {
        throw new RuleViolationError('TOTP_ALREADY_ENABLED', '2FA já está ativo.');
      }
      if (!state.secretEnc) {
        throw new UnauthenticatedError('TOTP_SETUP_MISSING', 'Inicie a configuração do 2FA.');
      }

      let secret: Buffer;
      try {
        // O secret é cifrado/gravado como texto Base32 (mesma forma exibida ao usuário).
        secret = base32Decode(this.box.open(state.secretEnc));
      } catch {
        throw new UnauthenticatedError('TOTP_SETUP_MISSING', 'Reinicie a configuração do 2FA.');
      }
      if (!verifyTotp(secret, input.code, Math.floor(now.getTime() / 1000)).ok) {
        throw new UnauthenticatedError('TOTP_CODE_INVALID', 'Código inválido.');
      }

      await this.repo.activateTotp(input.userId, now);
      const codes = generateRecoveryCodes();
      await this.repo.replaceRecoveryCodes(
        input.userId,
        codes.map((c) => ({ id: this.ids.next(), codeHash: c.hash, createdAt: now })),
      );
      return { recoveryCodes: codes.map((c) => c.plain) };
    });
  }
}
