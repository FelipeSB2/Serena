import { createDecipheriv, createCipheriv, randomBytes } from 'node:crypto';
import type { TotpSecretBox } from '../application/ports';

/** AES-256-GCM sobre `node:crypto` (nativo, sem dependências). Implementa a porta TotpSecretBox. */
export class AesGcmTotpSecretBox implements TotpSecretBox {
  private static readonly NONCE_BYTES = 12;

  constructor(private readonly key: Buffer) {
    if (key.length !== 32) {
      throw new Error('TOTP_ENC_KEY deve decodificar exatamente 32 bytes (AES-256)');
    }
  }

  seal(plaintext: string): Buffer {
    const nonce = randomBytes(AesGcmTotpSecretBox.NONCE_BYTES);
    const cipher = createCipheriv('aes-256-gcm', this.key, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, ciphertext, cipher.getAuthTag()]);
  }

  open(sealed: Buffer): string {
    const nonce = sealed.subarray(0, AesGcmTotpSecretBox.NONCE_BYTES);
    const tag = sealed.subarray(sealed.length - 16);
    const ciphertext = sealed.subarray(AesGcmTotpSecretBox.NONCE_BYTES, sealed.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', this.key, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  }
}

/** Aceita base64 ou base64url de 32 bytes (geração: `openssl rand -base64 32`). */
export function parseTotpEncKey(raw: string): Buffer {
  const buf = Buffer.from(raw.trim(), 'base64');
  if (buf.length !== 32) {
    throw new Error(
      `TOTP_ENC_KEY inválida: decodifica ${buf.length} bytes, esperados 32 (gere com openssl rand -base64 32)`,
    );
  }
  return buf;
}
