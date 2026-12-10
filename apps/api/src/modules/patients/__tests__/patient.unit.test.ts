import { describe, expect, it } from 'vitest';
import { AesGcmFieldCipher } from '../infrastructure/field-cipher';
import {
  assertValidBirthDate,
  assertValidCpf,
  assertValidFullName,
  assertValidPhone,
  isValidCpf,
  maskCpfDigits,
} from '../domain/patient';
import { RuleViolationError } from '../../shared-kernel/public-api';

const KEY = 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=';

describe('patients — domínio (F1.5)', () => {
  describe('CPF (§13.1)', () => {
    it('valida dígitos verificadores', () => {
      expect(isValidCpf('111.444.777-35')).toBe(true);
      expect(isValidCpf('52998224725')).toBe(true);
      expect(isValidCpf('111.111.111-11')).toBe(false);
      expect(isValidCpf('111.444.777-34')).toBe(false);
      expect(isValidCpf('123')).toBe(false);
      expect(isValidCpf('abcdefghijk')).toBe(false);
    });

    it('assertValidCpf normaliza dígitos e rejeita inválido', () => {
      expect(assertValidCpf('111.444.777-35')).toBe('11144477735');
      expect(assertValidCpf('')).toBeNull();
      expect(assertValidCpf(null)).toBeNull();
      expect(() => assertValidCpf('999.999.999-99')).toThrow(RuleViolationError);
    });

    it('máscara mostra só os 2 últimos dígitos', () => {
      expect(maskCpfDigits('11144477735')).toBe('***.***.***-35');
    });
  });

  describe('nome / telefone / nascimento', () => {
    it('normaliza e valida nome', () => {
      expect(assertValidFullName('  Maria   da Silva ')).toBe('Maria da Silva');
      expect(() => assertValidFullName('M')).toThrow(RuleViolationError);
      expect(() => assertValidFullName('M'.repeat(121))).toThrow(RuleViolationError);
    });

    it('valida telefone relaxado', () => {
      expect(assertValidPhone('+55 11 91234-5678')).toBe('+55 11 91234-5678');
      expect(assertValidPhone('')).toBeNull();
      expect(assertValidPhone(null)).toBeNull();
      expect(() => assertValidPhone('abc')).toThrow(RuleViolationError);
    });

    it('valida nascimento ISO', () => {
      expect(assertValidBirthDate('1990-05-12')).toBe('1990-05-12');
      expect(assertValidBirthDate('')).toBeNull();
      expect(() => assertValidBirthDate('12/05/1990')).toThrow(RuleViolationError);
    });
  });

  describe('FieldCipher (D-F1.5-3/4)', () => {
    it('round-trip AES-256-GCM', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      const enc = cipher.encrypt('11144477735');
      expect(enc.toString('hex')).not.toContain('11144477735');
      expect(cipher.decrypt(enc)).toBe('11144477735');
    });

    it('nonce aleatório a cada cifra (mesmo texto → ciphertexts distintos)', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      expect(Buffer.compare(cipher.encrypt('x'), cipher.encrypt('x'))).not.toBe(0);
    });

    it('índice cego é determinístico e não reversível', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      expect(cipher.blindIndex('11144477735')).toBe(cipher.blindIndex('111.444.777-35'));
      expect(cipher.blindIndex('11144477735')).not.toContain('11144477735');
    });

    it('tamper → decrypt falha (GCM tag)', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      const enc = cipher.encrypt('11144477735');
      const idx = enc.length - 1;
      enc[idx] = (enc[idx] ?? 0) ^ 0xff;
      expect(() => cipher.decrypt(enc)).toThrow();
    });

    it('CPF nunca em claro no banco (§13.1)', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      const enc = cipher.encrypt('11144477735');
      expect(enc.toString('hex')).not.toContain('11144477735');
    });

    it('índice cego tem 64 chars hex e é estável', () => {
      const cipher = new AesGcmFieldCipher(KEY);
      const blind = cipher.blindIndex('11144477735');
      expect(blind).toHaveLength(64);
      expect(blind).toMatch(/^[0-9a-f]{64}$/);
    });

    it('chave errada → fail-fast', () => {
      expect(() => new AesGcmFieldCipher('c2hvcnQ=')).toThrow(/32 bytes/);
    });
  });
});
