import { createCipheriv, createDecipheriv, createHmac, randomBytes } from 'node:crypto';
import type { FieldCipher } from '../application/ports';

/**
 * §13.1: cifra por campo para CPF (AES-256-GCM) + índice cego (HMAC-SHA256) para busca.
 * Chave base64 de 32 bytes da config `FIELD_ENC_KEY`; a chave do índice cego é derivada
 * com separação de domínio (`blind/v1`) para que comprometimento de uma não abra a outra.
 * Mesma técnica do box TOTP do identity (ADR-0005 §11) — módulo próprio para rotação
 * independente (D-F1.5-4).
 */
export class AesGcmFieldCipher implements FieldCipher {
  private readonly encKey: Buffer;
  private readonly blindKey: Buffer;

  constructor(base64Key: string) {
    const key = Buffer.from(base64Key.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    if (key.length !== 32) {
      throw new Error('FIELD_ENC_KEY deve decodificar 32 bytes (openssl rand -base64 32).');
    }
    this.encKey = key;
    this.blindKey = createHmac('sha256', key).update('serena/patients/blind-index/v1').digest();
  }

  encrypt(plaintext: string): Buffer {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.encKey, nonce);
    const ct = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return Buffer.concat([nonce, ct, cipher.getAuthTag()]);
  }

  decrypt(ciphertext: Buffer): string {
    if (ciphertext.length < 12 + 16) {
      throw new Error('ciphertext de CPF inválido.');
    }
    const nonce = ciphertext.subarray(0, 12);
    const tag = ciphertext.subarray(ciphertext.length - 16);
    const body = ciphertext.subarray(12, ciphertext.length - 16);
    const decipher = createDecipheriv('aes-256-gcm', this.encKey, nonce);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(body), decipher.final()]).toString('utf8');
  }

  blindIndex(plaintext: string): string {
    // Normaliza para dígitos antes do HMAC: o índice é estável para qualquer
    // formatação de entrada ('111.444.777-35' ≡ '11144477735').
    const digits = plaintext.replace(/\D+/g, '');
    return createHmac('sha256', this.blindKey).update(digits, 'utf8').digest('hex');
  }
}

/** Valida a chave na partida (fail-fast, padrão D-F1.3-2). */
export function parseFieldEncKey(base64Key: string): Buffer {
  const key = Buffer.from(base64Key.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (key.length !== 32) {
    throw new Error('FIELD_ENC_KEY deve decodificar 32 bytes (openssl rand -base64 32).');
  }
  return key;
}
