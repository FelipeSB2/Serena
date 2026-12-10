import { createHash, createHmac, randomBytes } from 'node:crypto';

/**
 * TOTP RFC 6238 (D-10 / F1.3) — função pura do domínio, sem dependências externas.
 * Parâmetros adotados (interoperáveis com Google Authenticator/Aegis/1Password):
 * HMAC-SHA-1, 6 dígitos, período 30 s, janela ±1 período para drift de relógio.
 *
 * Testado contra os vetores oficiais do RFC 6238 (SHA-1) em `totp.unit.test.ts`.
 * `node:crypto` no domínio segue o precedente de `tokens.ts`/`UuidV7Generator`:
 * geração/derivação determinística-externa, não I/O de negócio.
 */

export const TOTP_PERIOD_SEC = 30;
export const TOTP_DIGITS = 6;
/** Quantos períodos para trás/frente aceitamos (drift de relógio do usuário). */
export const TOTP_WINDOW = 1;

/** Base32 RFC 4648 (A–Z, 2–7). Usada para o secret do TOTP e para códigos de recuperação. */
const B32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function base32Encode(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

/** Decodifica Base32 tolerante: minúsculas, espaços/hífens e padding são ignorados. */
export function base32Decode(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[\s\-=]/g, '');
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of clean) {
    const idx = B32_ALPHABET.indexOf(ch);
    if (idx === -1) throw new Error('base32: caractere inválido');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

/** HOTP RFC 4226 (base do TOTP): truncamento dinâmico + dígitos decimais. */
export function hotp(secret: Buffer, counter: number, digits: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', secret).update(buf).digest();
  const offset = digest[digest.length - 1]! & 0x0f;
  const bin =
    ((digest[offset]! & 0x7f) << 24) |
    ((digest[offset + 1]! & 0xff) << 16) |
    ((digest[offset + 2]! & 0xff) << 8) |
    (digest[offset + 3]! & 0xff);
  return (bin % 10 ** digits).toString().padStart(digits, '0');
}

/** Código TOTP de um instante (unix segundos). */
export function totpAt(secret: Buffer, unixSeconds: number, digits = TOTP_DIGITS): string {
  return hotp(secret, Math.floor(unixSeconds / TOTP_PERIOD_SEC), digits);
}

/**
 * Verificação com janela ±`TOTP_WINDOW` períodos. Retorna o deslocamento de período
 * aceito (0 = período corrente, -1/+1 = drift) ou `null` se nenhum código casa.
 */
export function verifyTotp(
  secret: Buffer,
  code: string,
  unixSeconds: number,
): { ok: true; driftPeriods: number } | { ok: false } {
  if (!/^\d{6}$/.test(code)) return { ok: false };
  const counter = Math.floor(unixSeconds / TOTP_PERIOD_SEC);
  for (let drift = -TOTP_WINDOW; drift <= TOTP_WINDOW; drift++) {
    if (hotp(secret, counter + drift, TOTP_DIGITS) === code) {
      return { ok: true, driftPeriods: drift };
    }
  }
  return { ok: false };
}

/** URI padrão otpauth:// — o front renderiza o QR a partir dela. */
export function otpauthUrl(params: {
  issuer: string;
  account: string;
  secretBase32: string;
}): string {
  const label = encodeURIComponent(`${params.issuer}:${params.account}`);
  const query = new URLSearchParams({
    secret: params.secretBase32,
    issuer: params.issuer,
    algorithm: 'SHA1',
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SEC),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}

// ---- códigos de recuperação (F1.3 D-F1.3-6) ----

export const RECOVERY_CODES_COUNT = 10;
/** 5 bytes = 40 bits = 8 chars Base32 (2^40 por código). */
const RECOVERY_CODE_BYTES = 5;

export interface RecoveryCode {
  /** Valor bruto, exibido `XXXXX-XXXXX` — nunca persistido nem logado. */
  readonly plain: string;
  /** SHA-256 (hex) do valor normalizado — o que se persiste. */
  readonly hash: string;
}

/** Gera um lote de códigos de recuperação de uso único. */
export function generateRecoveryCodes(count: number = RECOVERY_CODES_COUNT): RecoveryCode[] {
  const seen = new Set<string>();
  const out: RecoveryCode[] = [];
  while (out.length < count) {
    const plain = formatRecoveryCode(base32Encode(randomBytes(RECOVERY_CODE_BYTES)));
    if (seen.has(plain)) continue;
    seen.add(plain);
    out.push({ plain, hash: recoveryCodeHash(plain) });
  }
  return out;
}

/** Exibição canônica: `XXXX-XXXX` (5 bytes = 40 bits = 8 chars Base32). */
export function formatRecoveryCode(base32NoPad: string): string {
  return `${base32NoPad.slice(0, 4)}-${base32NoPad.slice(4, 8)}`;
}

/** Normaliza a entrada do usuário: minúsculas/hífens/espaços viram a forma canônica. */
export function normalizeRecoveryCode(input: string): string {
  return input.trim().toUpperCase().replace(/[\s-]/g, '');
}

/** Hash persistido do código — sempre sobre a forma normalizada (hífen/espaço/caso não importam). */
export function recoveryCodeHash(input: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(input)).digest('hex');
}
