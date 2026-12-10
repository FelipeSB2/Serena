import { describe, expect, it } from 'vitest';
import {
  PURCHASE_STATUSES,
  assertPurchaseStatus,
  assertValidSnapshot,
  canTransition,
  packageExpiry,
  paymentDeadline,
} from '../domain/purchase';
import { RuleViolationError } from '../../shared-kernel/public-api';

const SNAPSHOT = {
  templateId: '01-template',
  templateVersion: 2,
  name: 'Essencial',
  sessions: 4,
  sessionDurationMin: 50,
  totalPriceCents: 80000,
  validityDays: 90,
  issuedAt: '2026-12-10T12:00:00.000Z',
};

describe('purchases — máquina de estados do M05 (§7)', () => {
  it('pendente resolve em ACTIVE|CANCELLED|REJECTED|EXPIRED; ativa termina em EXHAUSTED|EXPIRED|REFUNDED', () => {
    expect(canTransition('PENDING_PAYMENT', 'ACTIVE')).toBe(true);
    expect(canTransition('PENDING_PAYMENT', 'CANCELLED')).toBe(true);
    expect(canTransition('PENDING_PAYMENT', 'REJECTED')).toBe(true);
    expect(canTransition('PENDING_PAYMENT', 'EXPIRED')).toBe(true);
    expect(canTransition('ACTIVE', 'EXHAUSTED')).toBe(true);
    expect(canTransition('ACTIVE', 'EXPIRED')).toBe(true);
    expect(canTransition('ACTIVE', 'REFUNDED')).toBe(true);

    // Sem pulos nem retornos.
    expect(canTransition('PENDING_PAYMENT', 'REFUNDED')).toBe(false);
    expect(canTransition('PENDING_PAYMENT', 'EXHAUSTED')).toBe(false);
    expect(canTransition('ACTIVE', 'ACTIVE')).toBe(false);
    expect(canTransition('REFUNDED', 'ACTIVE')).toBe(false);
    expect(canTransition('EXPIRED', 'ACTIVE')).toBe(false);
    expect(canTransition('REJECTED', 'PENDING_PAYMENT')).toBe(false);
  });

  it('todos os 7 estados declarados; status inválido é barrado', () => {
    expect(PURCHASE_STATUSES).toEqual([
      'PENDING_PAYMENT',
      'ACTIVE',
      'EXHAUSTED',
      'EXPIRED',
      'CANCELLED',
      'REJECTED',
      'REFUNDED',
    ]);
    expect(() => assertPurchaseStatus('PAID')).toThrow(RuleViolationError);
    expect(assertPurchaseStatus('ACTIVE')).toBe('ACTIVE');
  });
});

describe('purchases — datas do contrato (D-03/D-13)', () => {
  it('validade do pacote: confirmação + validityDays do snapshot', () => {
    const activatedAt = new Date('2026-12-10T12:00:00Z');
    expect(packageExpiry(activatedAt, SNAPSHOT).toISOString()).toBe('2027-03-10T12:00:00.000Z');
  });

  it('prazo de pagamento (D-13): aceite + dias configuráveis (default 7)', () => {
    const acceptedAt = new Date('2026-12-10T12:00:00Z');
    expect(paymentDeadline(acceptedAt, 7).toISOString()).toBe('2026-12-17T12:00:00.000Z');
    expect(paymentDeadline(acceptedAt, 1).toISOString()).toBe('2026-12-11T12:00:00.000Z');
  });
});

describe('purchases — snapshot de termos (§7/M05 imutável)', () => {
  it('snapshot válido passa; campos obrigatórios e tipos sanos são exigidos', () => {
    expect(assertValidSnapshot(SNAPSHOT)).toEqual(SNAPSHOT);
    expect(() => assertValidSnapshot({ ...SNAPSHOT, sessions: 0 })).toThrow(RuleViolationError);
    expect(() => assertValidSnapshot({ ...SNAPSHOT, totalPriceCents: -1 })).toThrow(
      RuleViolationError,
    );
    expect(() => assertValidSnapshot({ ...SNAPSHOT, totalPriceCents: 10.5 })).toThrow(
      RuleViolationError,
    );
    expect(() => assertValidSnapshot({ ...SNAPSHOT, templateVersion: 0 })).toThrow(
      RuleViolationError,
    );
    expect(() => assertValidSnapshot({ ...SNAPSHOT, validityDays: 0 })).toThrow(RuleViolationError);
    expect(() => assertValidSnapshot({ ...SNAPSHOT, issuedAt: undefined as never })).toThrow(
      RuleViolationError,
    );
  });
});
