import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TIMEZONE,
  assertProfessionalStatus,
  assertValidDisplayName,
  assertValidTimezone,
  isValidIanaTimezone,
  normalizeRegistryCode,
} from '../domain/professional';
import { RuleViolationError } from '../../shared-kernel/public-api';

describe('professionals — domínio (F1.4)', () => {
  describe('fuso horário (D-14)', () => {
    it('aceita fusos IANA conhecidos e o default do Brasil', () => {
      expect(isValidIanaTimezone('America/Sao_Paulo')).toBe(true);
      expect(isValidIanaTimezone('America/Manaus')).toBe(true);
      expect(isValidIanaTimezone('Europe/Lisbon')).toBe(true);
      expect(isValidIanaTimezone('UTC')).toBe(true);
      expect(DEFAULT_TIMEZONE).toBe('America/Sao_Paulo');
    });

    it('rejeita strings livres / vazias / excessivas', () => {
      expect(isValidIanaTimezone('Não/Sou-Fuso')).toBe(false);
      expect(isValidIanaTimezone('')).toBe(false);
      expect(isValidIanaTimezone('America; DROP TABLE x')).toBe(false);
      expect(isValidIanaTimezone('A'.repeat(65))).toBe(false);
    });

    it('assertValidTimezone lança INVALID_TIMEZONE com código estável', () => {
      expect(() => assertValidTimezone('Zona/Boba')).toThrow(RuleViolationError);
      try {
        assertValidTimezone('Zona/Boba');
      } catch (e) {
        expect((e as RuleViolationError).code).toBe('INVALID_TIMEZONE');
      }
    });
  });

  describe('nome de exibição', () => {
    it('normaliza espaços e aceita limites 2–120', () => {
      expect(assertValidDisplayName('  Ana   Beatriz  ')).toBe('Ana Beatriz');
      expect(assertValidDisplayName('A'.repeat(120))).toBe('A'.repeat(120));
    });

    it('rejeita nomes curtos/longos', () => {
      expect(() => assertValidDisplayName('A')).toThrow(RuleViolationError);
      expect(() => assertValidDisplayName('A'.repeat(121))).toThrow(RuleViolationError);
    });
  });

  describe('registro profissional (opcional)', () => {
    it('aceita ausente/vazio → null', () => {
      expect(normalizeRegistryCode(null)).toBeNull();
      expect(normalizeRegistryCode(undefined)).toBeNull();
      expect(normalizeRegistryCode('   ')).toBeNull();
    });

    it('aceita CRP formatado nos limites 2–60', () => {
      expect(normalizeRegistryCode(' CRP 06/12345 ')).toBe('CRP 06/12345');
      expect(normalizeRegistryCode('X'.repeat(60))).toBe('X'.repeat(60));
    });

    it('rejeita tamanhos fora dos limites', () => {
      expect(() => normalizeRegistryCode('X')).toThrow(RuleViolationError);
      expect(() => normalizeRegistryCode('X'.repeat(61))).toThrow(RuleViolationError);
    });
  });

  describe('situação', () => {
    it('aceita ACTIVE/INACTIVE e rejeita o resto', () => {
      expect(assertProfessionalStatus('ACTIVE')).toBe('ACTIVE');
      expect(assertProfessionalStatus('INACTIVE')).toBe('INACTIVE');
      expect(() => assertProfessionalStatus('PAUSED')).toThrow(RuleViolationError);
    });
  });
});
