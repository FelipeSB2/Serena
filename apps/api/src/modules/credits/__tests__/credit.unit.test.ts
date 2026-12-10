import { describe, expect, it } from 'vitest';
import {
  CREDIT_ORIGINS,
  LEDGER_OPERATIONS,
  assertCreditOrigin,
  assertLedgerOperation,
  assertValidQuantity,
  assertValidReason,
  grantKeyForPurchase,
  professionalActor,
  purchaseActor,
  systemActor,
} from '../domain/credit';
import { RuleViolationError } from '../../shared-kernel/public-api';

describe('credits — enumerações fechadas (M07, D-03)', () => {
  it('origens de lote: compra, devolução em carência, bônus, ajuste', () => {
    expect(CREDIT_ORIGINS).toEqual(['PURCHASE', 'GRACE_RETURN', 'BONUS', 'ADJUSTMENT']);
    expect(() => assertCreditOrigin('GIFT')).toThrow(RuleViolationError);
    expect(assertCreditOrigin('BONUS')).toBe('BONUS');
  });

  it('operações do ledger cobrem o ciclo completo (reserve/consume chegam na Fase 3)', () => {
    expect(LEDGER_OPERATIONS).toEqual([
      'GRANT',
      'RESERVE',
      'RELEASE',
      'CONSUME',
      'EXPIRE',
      'GRACE_RETURN',
      'ADJUST',
      'REVERSE',
    ]);
    expect(() => assertLedgerOperation('TRANSFER')).toThrow(RuleViolationError);
    expect(assertLedgerOperation('GRANT')).toBe('GRANT');
  });
});

describe('credits — invariantes de quantidade e motivo (§8.3)', () => {
  it('quantidade: inteiro > 0 (contagem de sessões, nunca float nem zero)', () => {
    expect(assertValidQuantity(1)).toBe(1);
    expect(assertValidQuantity(12)).toBe(12);
    expect(() => assertValidQuantity(0)).toThrow(RuleViolationError);
    expect(() => assertValidQuantity(-3)).toThrow(RuleViolationError);
    expect(() => assertValidQuantity(2.5)).toThrow(RuleViolationError);
    expect(() => assertValidQuantity(NaN)).toThrow(RuleViolationError);
  });

  it('motivo: 3 a 200 caracteres após trim (auditável)', () => {
    expect(assertValidReason('  cortesia de aniversário  ')).toBe('cortesia de aniversário');
    expect(() => assertValidReason('ab')).toThrow(RuleViolationError);
    expect(() => assertValidReason('x'.repeat(201))).toThrow(RuleViolationError);
    expect(() => assertValidReason('   ')).toThrow(RuleViolationError);
  });
});

describe('credits — chaves e actors auditáveis', () => {
  it('chave de idempotência do grant deriva do purchase_id (F2.3)', () => {
    expect(grantKeyForPurchase('abc-123')).toBe('grant:abc-123');
  });

  it('actors: system/professional/purchase — parseáveis e sem PII', () => {
    expect(systemActor('credits.expire-due')).toBe('system:credits.expire-due');
    expect(professionalActor('uuid-1')).toBe('professional:uuid-1');
    expect(purchaseActor('uuid-2')).toBe('purchase:uuid-2');
    expect(purchaseActor('uuid-2').split(':')[0]).toBe('purchase');
  });
});
