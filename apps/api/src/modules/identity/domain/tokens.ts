import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Tokens opacos de 256 bits (base64url) para sessão (access/refresh) e recuperação de
 * senha. O banco guarda apenas o SHA-256 (hex) — o token bruto nunca é persistido por
 * este módulo (ADR-0005). Comparação sempre em tempo constante.
 *
 * Nota: `node:crypto` no domínio segue o precedente do `UuidV7Generator` (shared-kernel):
 * geração de aleatoriedade é determinística-externa, não I/O de negócio.
 */
export interface OpaqueToken {
  /** Valor bruto — existe apenas na memória do processo e nos cookies/e-mail. */
  readonly value: string;
  /** SHA-256 (hex) — o que se persiste. */
  readonly hash: string;
}

export function generateOpaqueToken(): OpaqueToken {
  const value = randomBytes(32).toString('base64url');
  return { value, hash: sha256Hex(value) };
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function constantTimeEquals(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}
