import { describe, expect, it } from 'vitest';
import {
  base32Decode,
  base32Encode,
  formatRecoveryCode,
  generateRecoveryCodes,
  hotp,
  normalizeRecoveryCode,
  otpauthUrl,
  recoveryCodeHash,
  RECOVERY_CODES_COUNT,
  totpAt,
  verifyTotp,
} from '../domain/totp';
import { AesGcmTotpSecretBox, parseTotpEncKey } from '../infrastructure/totp-secret-box';

describe('TOTP — vetores oficiais do RFC 6238 (SHA-1)', () => {
  // Secret ASCII "12345678901234567890" (20 bytes), T0=0, passo 30s — anexo B do RFC.
  const secret = Buffer.from('12345678901234567890', 'ascii');
  const cases: Array<[number, string]> = [
    [59, '94287082'],
    [1_111_111_109, '07081804'],
    [1_111_111_111, '14050471'],
    [1_234_567_890, '89005924'],
    [2_000_000_000, '69279037'],
    [20_000_000_000, '65353130'],
  ];

  it.each(cases)('T=%d ⇒ código %s (8 dígitos)', (unixSeconds, expected) => {
    expect(hotp(secret, Math.floor(unixSeconds / 30), 8)).toBe(expected);
    expect(totpAt(secret, unixSeconds, 8)).toBe(expected);
  });

  it('janela ±1 período aceita drift; ±2 rejeita', () => {
    const now = 2_000_000_000;
    const center = totpAt(secret, now, 6);
    expect(verifyTotp(secret, center, now).ok).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 30, 6), now).ok).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now + 30, 6), now).ok).toBe(true);
    expect(verifyTotp(secret, totpAt(secret, now - 60, 6), now).ok).toBe(false);
    expect(verifyTotp(secret, totpAt(secret, now + 60, 6), now).ok).toBe(false);
  });

  it('rejeita formatos que não são 6 dígitos', () => {
    expect(verifyTotp(secret, '28708', 59).ok).toBe(false);
    expect(verifyTotp(secret, '2870823', 59).ok).toBe(false);
    expect(verifyTotp(secret, 'abcdef', 59).ok).toBe(false);
    expect(verifyTotp(secret, '', 59).ok).toBe(false);
  });

  it('otpauthUrl contém issuer, account e parâmetros padrão', () => {
    const url = otpauthUrl({ issuer: 'Serena', account: 'ana@x.com', secretBase32: 'ABC23456' });
    expect(url).toBe(
      'otpauth://totp/Serena%3Aana%40x.com?secret=ABC23456&issuer=Serena&algorithm=SHA1&digits=6&period=30',
    );
  });
});

describe('Base32 (RFC 4648)', () => {
  const vectors: Array<[string, string]> = [
    ['', ''],
    ['f', 'MY'],
    ['fo', 'MZXQ'],
    ['foo', 'MZXW6'],
    ['foob', 'MZXW6YQ'],
    ['fooba', 'MZXW6YTB'],
    ['foobar', 'MZXW6YTBOI'],
  ];

  it.each(vectors)('encode(%j) ⇒ %j (sem padding)', (plain, expected) => {
    expect(base32Encode(Buffer.from(plain, 'ascii'))).toBe(expected);
  });

  it.each(vectors.filter(([p]) => p !== ''))('decode(%j) ⇒ %j (roundtrip)', (plain, encoded) => {
    expect(base32Decode(encoded).toString('ascii')).toBe(plain);
  });

  it('decode tolera minúsculas, hífens, espaços e padding', () => {
    expect(base32Decode('mzxw6 ytboi').toString('ascii')).toBe('foobar');
    expect(base32Decode('mzxw6-ytboi').toString('ascii')).toBe('foobar');
    expect(base32Decode('MZXW6YTBOI======').toString('ascii')).toBe('foobar');
  });

  it('decode rejeita caractere fora do alfabeto (1, 8, 9, 0)', () => {
    expect(() => base32Decode('MZXW8')).toThrow();
  });
});

describe('códigos de recuperação', () => {
  it('gera o lote completo, único e no formato XXXXX-XXXXX', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODES_COUNT);
    const plains = codes.map((c) => c.plain);
    expect(new Set(plains).size).toBe(RECOVERY_CODES_COUNT);
    for (const plain of plains) {
      expect(plain).toMatch(/^[A-Z2-7]{4}-[A-Z2-7]{4}$/);
    }
  });

  it('hash é estável sobre a forma normalizada e difere entre códigos', () => {
    const a = generateRecoveryCodes()[0]!;
    expect(recoveryCodeHash(a.plain)).toBe(a.hash);
    expect(recoveryCodeHash(normalizeRecoveryCode(a.plain))).toBe(a.hash);
    const b = generateRecoveryCodes()[0]!;
    expect(a.hash).not.toBe(b.hash);
  });

  it('normalização: minúsculas, hífens e espaços não mudam o resultado', () => {
    const canonical = formatRecoveryCode('ABCDE234');
    expect(canonical).toBe('ABCD-E234');
    expect(normalizeRecoveryCode('abcd-e234')).toBe('ABCDE234');
    expect(normalizeRecoveryCode(' abcd e234 ')).toBe('ABCDE234');
    expect(normalizeRecoveryCode(canonical)).toBe('ABCDE234');
  });
});

describe('TotpSecretBox (AES-256-GCM)', () => {
  const key = parseTotpEncKey('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=');

  it('parseTotpEncKey aceita 32 bytes e rejeita outros tamanhos', () => {
    expect(parseTotpEncKey('AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=')).toHaveLength(32);
    expect(() => parseTotpEncKey('AAECAwQ=')).toThrow();
    expect(() => parseTotpEncKey('chave-invalida!!')).toThrow();
  });

  it('roundtrip: seal → open devolve o original', () => {
    const box = new AesGcmTotpSecretBox(key);
    const plain = 'JBSWY3DPEHPK3PXP';
    const sealed = box.seal(plain);
    expect(sealed.length).toBeGreaterThan(16 + 12);
    expect(box.open(sealed)).toBe(plain);
  });

  it('cifragem é não-determinística (nonce aleatório por chamada)', () => {
    const box = new AesGcmTotpSecretBox(key);
    expect(Buffer.compare(box.seal('x'), box.seal('x'))).not.toBe(0);
  });

  it('ciphertext adulterado é rejeitado (tag GCM)', () => {
    const box = new AesGcmTotpSecretBox(key);
    const sealed = box.seal('JBSWY3DPEHPK3PXP');
    sealed[sealed.length - 5]! ^= 0x01;
    expect(() => box.open(sealed)).toThrow();
  });

  it('chave errada é rejeitada', () => {
    const box1 = new AesGcmTotpSecretBox(key);
    const otherKey = Buffer.alloc(32, 7);
    const box2 = new AesGcmTotpSecretBox(otherKey);
    expect(() => box2.open(box1.seal('x'))).toThrow();
  });
});
