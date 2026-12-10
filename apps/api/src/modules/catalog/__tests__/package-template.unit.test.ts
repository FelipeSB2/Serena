import { describe, expect, it } from 'vitest';
import {
  assertValidPrice,
  assertValidSessionDuration,
  assertValidSessions,
  assertValidTemplateName,
  assertValidValidityDays,
  toPackageTerms,
} from '../domain/package-template';
import type { PackageTemplate } from '../domain/package-template';
import { RuleViolationError } from '../../shared-kernel/public-api';

const base: PackageTemplate = {
  id: '01-t',
  professionalId: '01-p',
  name: 'Essencial',
  description: '',
  sessions: 4,
  sessionDurationMin: 50,
  totalPriceCents: 80000,
  validityDays: 90,
  status: 'ACTIVE',
  version: 1,
  createdAt: new Date('2026-12-10T12:00:00Z'),
  updatedAt: new Date('2026-12-10T12:00:00Z'),
};

describe('catalog — invariantes do M04 (funções lançam)', () => {
  it('sessões inválidas', () => {
    expect(() => assertValidSessions(0)).toThrow(RuleViolationError);
    expect(() => assertValidSessions(-1)).toThrow(RuleViolationError);
    expect(() => assertValidSessions(2.5)).toThrow(RuleViolationError);
  });
  it('duração inválida', () => {
    expect(() => assertValidSessionDuration(0)).toThrow(RuleViolationError);
  });
  it('valor: 0 é aceito, negativo e não-inteiro não', () => {
    expect(assertValidPrice(0)).toBe(0);
    expect(() => assertValidPrice(-1)).toThrow(RuleViolationError);
    expect(() => assertValidPrice(99.9)).toThrow(RuleViolationError);
  });
  it('validade inválida', () => {
    expect(() => assertValidValidityDays(0)).toThrow(RuleViolationError);
    expect(() => assertValidValidityDays(4000)).toThrow(RuleViolationError);
  });
  it('nome e descrição com limites', () => {
    expect(assertValidTemplateName(' Essencial ')).toBe('Essencial');
    expect(() => assertValidTemplateName('A')).toThrow(RuleViolationError);
    expect(() => assertValidTemplateName('A'.repeat(81))).toThrow(RuleViolationError);
    expect(assertValidTemplateName('Bom')).toBe('Bom');
  });
});

describe('catalog — PackageTerms (snapshot imutável, M04)', () => {
  it('congela as condições comerciais com a versão do template', () => {
    const terms = toPackageTerms(base);
    expect(terms).toEqual({
      templateId: '01-t',
      templateVersion: 1,
      name: 'Essencial',
      sessions: 4,
      sessionDurationMin: 50,
      totalPriceCents: 80000,
      validityDays: 90,
      issuedAt: '2026-12-10T12:00:00.000Z',
    });
  });

  it('duas versões → snapshots com templateVersion diferente (M05 compara)', () => {
    const v2: PackageTemplate = { ...base, version: 2, totalPriceCents: 90000 };
    expect(toPackageTerms(base).templateVersion).toBe(1);
    expect(toPackageTerms(v2).templateVersion).toBe(2);
    expect(toPackageTerms(v2).totalPriceCents).toBe(90000);
  });
});
