import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MANUAL_INSTRUCTIONS,
  PAYMENT_KINDS,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  assertPaymentKind,
  assertPaymentMethod,
  assertPaymentReferenceType,
  assertPaymentStatus,
  assertValidAmount,
  assertValidInstructions,
  assertValidRejectionReason,
  canTransition,
} from '../domain/payment';
import { RuleViolationError } from '../../shared-kernel/public-api';

describe('payments — máquina de estados do M06 (§7)', () => {
  it('PENDING → CONFIRMED|REJECTED|CANCELLED; CONFIRMED → REFUNDED; terminais não saem', () => {
    expect(canTransition('PENDING', 'CONFIRMED')).toBe(true);
    expect(canTransition('PENDING', 'REJECTED')).toBe(true);
    expect(canTransition('PENDING', 'CANCELLED')).toBe(true);
    expect(canTransition('CONFIRMED', 'REFUNDED')).toBe(true);

    expect(canTransition('PENDING', 'REFUNDED')).toBe(false); // nunca pula para estornado
    expect(canTransition('CONFIRMED', 'REJECTED')).toBe(false); // confirmado não volta
    expect(canTransition('CONFIRMED', 'PENDING')).toBe(false); // sem retorno
    expect(canTransition('REFUNDED', 'PENDING')).toBe(false);
    expect(canTransition('REJECTED', 'CONFIRMED')).toBe(false);
    expect(canTransition('CANCELLED', 'CONFIRMED')).toBe(false);
    expect(canTransition('REFUNDED', 'REFUNDED')).toBe(false);
  });

  it('todos os estados são alcançáveis e declarados', () => {
    expect(PAYMENT_STATUSES).toEqual(['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED', 'REFUNDED']);
  });

  it('enumerações fechadas: método, espécie e referência', () => {
    expect(PAYMENT_METHODS).toEqual(['MANUAL']);
    expect(PAYMENT_KINDS).toEqual(['CHARGE', 'PARTIAL_REFUND']);
    expect(() => assertPaymentMethod('PIX')).toThrow(RuleViolationError);
    expect(assertPaymentMethod('MANUAL')).toBe('MANUAL');
    expect(() => assertPaymentKind('CHARGEBACK')).toThrow(RuleViolationError);
    expect(assertPaymentKind('CHARGE')).toBe('CHARGE');
    expect(() => assertPaymentReferenceType('subscription')).toThrow(RuleViolationError);
    expect(assertPaymentReferenceType('purchase')).toBe('purchase');
    expect(() => assertPaymentStatus('OVERDUE')).toThrow(RuleViolationError);
    expect(assertPaymentStatus('PENDING')).toBe('PENDING');
  });
});

describe('payments — invariantes de valor e texto (§8.3)', () => {
  it('valor: inteiro em centavos ≥ 0; 0 é válido (cortesia); nunca float', () => {
    expect(assertValidAmount(0)).toBe(0);
    expect(assertValidAmount(12345)).toBe(12345);
    expect(() => assertValidAmount(-1)).toThrow(RuleViolationError);
    expect(() => assertValidAmount(10.5)).toThrow(RuleViolationError);
    expect(() => assertValidAmount(NaN)).toThrow(RuleViolationError);
  });

  it('instruções: trim, até 500, vazio vira padrão do provider manual', () => {
    expect(assertValidInstructions('  Pix 123  ')).toBe('Pix 123');
    expect(assertValidInstructions(null)).toBe('');
    expect(assertValidInstructions(undefined)).toBe('');
    expect(() => assertValidInstructions('x'.repeat(501))).toThrow(RuleViolationError);
    expect(DEFAULT_MANUAL_INSTRUCTIONS.length).toBeGreaterThan(0);
    expect(DEFAULT_MANUAL_INSTRUCTIONS.length).toBeLessThanOrEqual(500);
  });

  it('motivo de rejeição: 3 a 200 caracteres após trim', () => {
    expect(assertValidRejectionReason('  comprovante ilegível  ')).toBe('comprovante ilegível');
    expect(() => assertValidRejectionReason('ab')).toThrow(RuleViolationError);
    expect(() => assertValidRejectionReason('x'.repeat(201))).toThrow(RuleViolationError);
    expect(() => assertValidRejectionReason('   ')).toThrow(RuleViolationError);
  });
});
