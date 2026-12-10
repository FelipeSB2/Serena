import { UnauthenticatedError } from '../../shared-kernel/public-api';
import { base32Decode, recoveryCodeHash, verifyTotp } from '../domain/totp';
import type { IdentityRepository, TotpSecretBox } from './ports';

export type TwoFaCodeOrigin = 'TOTP' | 'RECOVERY';

/**
 * Verifica o campo `code` do 2FA: TOTP (6 dígitos) primeiro, código de recuperação
 * depois (D-F1.3-5). Recuperação consome o código (uso único) — chamar dentro da
 * transação que conclui a operação. Falha ⇒ `TOTP_CODE_INVALID` (401).
 */
export async function verifyTwoFaCode(
  deps: {
    repo: IdentityRepository;
    box: TotpSecretBox;
  },
  input: {
    userId: string;
    code: string;
    /** Secret TOTP cifrado — null quando só a recuperação pode valer. */
    secretEnc: Buffer | null;
    now: Date;
  },
): Promise<TwoFaCodeOrigin> {
  const { repo, box } = deps;
  const { userId, code, secretEnc, now } = input;

  if (secretEnc && /^\d{6}$/.test(code)) {
    let secret: Buffer;
    try {
      // Secret cifrado é texto Base32 (o mesmo exibido no setup) — volta a bytes crus.
      secret = base32Decode(box.open(secretEnc));
    } catch {
      // Secret ilegível (chave trocada/adulterado) — não vaza detalhe; código rejeitado.
      throw new UnauthenticatedError('TOTP_CODE_INVALID', 'Código inválido.');
    }
    if (verifyTotp(secret, code, Math.floor(now.getTime() / 1000)).ok) {
      return 'TOTP';
    }
  }

  const consumed = await repo.consumeRecoveryCode(userId, recoveryCodeHash(code), now);
  if (consumed) return 'RECOVERY';

  throw new UnauthenticatedError('TOTP_CODE_INVALID', 'Código inválido.');
}
