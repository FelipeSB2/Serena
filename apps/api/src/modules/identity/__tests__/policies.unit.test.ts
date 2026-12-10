import { describe, expect, it } from 'vitest';
import { lockDurationFor, LOCKOUT_STEPS } from '../domain/lockout-policy';
import { assertAcceptablePassword } from '../domain/password-policy';
import { generateOpaqueToken, sha256Hex } from '../domain/tokens';

describe('política de senha (NIST 800-63B)', () => {
  it('aceita senha longa comum (sem regra de composição)', () => {
    expect(() => assertAcceptablePassword('cavalo-rosa-quadro-lampada')).not.toThrow();
    expect(() => assertAcceptablePassword('1234-5678-9abc-defg!')).not.toThrow();
  });

  it('rejeita senha curta com código WEAK_PASSWORD', () => {
    expect(() => assertAcceptablePassword('curta123')).toThrowError(
      expect.objectContaining({ code: 'WEAK_PASSWORD' }),
    );
  });

  it('rejeita senha acima do máximo (128)', () => {
    expect(() => assertAcceptablePassword('a'.repeat(129))).toThrowError(
      expect.objectContaining({ code: 'WEAK_PASSWORD' }),
    );
    expect(() => assertAcceptablePassword('a'.repeat(128))).not.toThrow();
  });

  it('rejeita senhas triviais (case-insensitive)', () => {
    for (const pw of [
      'Password12',
      'QWERTYUIOP12',
      'senha123456',
      'PsicoManager1',
      '123456789012',
    ]) {
      expect(() => assertAcceptablePassword(pw), pw).toThrowError(
        expect.objectContaining({ code: 'WEAK_PASSWORD' }),
      );
    }
  });
});

describe('política de bloqueio progressivo', () => {
  it.each([
    [1, null],
    [4, null],
    [5, 15 * 60 * 1000],
    [9, 15 * 60 * 1000],
    [10, 60 * 60 * 1000],
    [14, 60 * 60 * 1000],
    [15, 24 * 60 * 60 * 1000],
    [137, 24 * 60 * 60 * 1000],
  ] as const)('%i tentativas falhas ⇒ bloqueio %s', (attempts, expected) => {
    expect(lockDurationFor(attempts)).toBe(expected);
  });

  it('tabela ordenada do limiar mais alto para o mais baixo (avaliação: maior bloqueio primeiro)', () => {
    for (let i = 1; i < LOCKOUT_STEPS.length; i++) {
      expect(LOCKOUT_STEPS[i]!.atAttempts).toBeLessThan(LOCKOUT_STEPS[i - 1]!.atAttempts);
      expect(LOCKOUT_STEPS[i]!.durationMs).toBeLessThan(LOCKOUT_STEPS[i - 1]!.durationMs);
    }
  });
});

describe('tokens opacos', () => {
  it('gera 256 bits em base64url, distintos a cada chamada', () => {
    const a = generateOpaqueToken();
    const b = generateOpaqueToken();
    expect(a.value).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a.value).not.toBe(b.value);
    expect(a.hash).toBe(sha256Hex(a.value));
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
  });
});
