/**
 * Entidades e invariantes do módulo `credits` (M07, F2.2).
 * Créditos = sessões contáveis em LOTES com validade própria (D-03); toda
 * movimentação vira lançamento no ledger append-only.
 * Plano: docs/plans/2026-12-10-fase2-payments.md (§3 credits, §18 D-03/D-04).
 */
import { RuleViolationError } from '../../shared-kernel/public-api';

export const CREDIT_ORIGINS = ['PURCHASE', 'GRACE_RETURN', 'BONUS', 'ADJUSTMENT'] as const;
export type CreditOrigin = (typeof CREDIT_ORIGINS)[number];

export const LEDGER_OPERATIONS = [
  'GRANT',
  'RESERVE',
  'RELEASE',
  'CONSUME',
  'EXPIRE',
  'GRACE_RETURN',
  'ADJUST',
  'REVERSE',
] as const;
export type LedgerOperation = (typeof LEDGER_OPERATIONS)[number];

export interface CreditLot {
  id: string;
  professionalId: string;
  patientId: string;
  purchaseId: string | null;
  origin: CreditOrigin;
  total: number;
  available: number;
  reserved: number;
  consumed: number;
  expired: number;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LedgerEntry {
  id: string;
  occurredAt: Date;
  professionalId: string;
  patientId: string;
  lotId: string;
  operation: LedgerOperation;
  quantity: number;
  reason: string;
  actor: string;
  appointmentId: string | null;
  idempotencyKey: string | null;
}

/** Consolidado do paciente para a tela de saldo. */
export interface CreditBalance {
  patientId: string;
  available: number;
  reserved: number;
  consumed: number;
  expired: number;
  lots: Array<{
    id: string;
    origin: CreditOrigin;
    purchaseId: string | null;
    total: number;
    available: number;
    expiresAt: string | null;
  }>;
}

export function assertCreditOrigin(s: string): CreditOrigin {
  if (!CREDIT_ORIGINS.includes(s as CreditOrigin)) {
    throw new RuleViolationError('INVALID_CREDIT_ORIGIN', `Origem de crédito inválida: "${s}".`);
  }
  return s as CreditOrigin;
}

export function assertLedgerOperation(s: string): LedgerOperation {
  if (!LEDGER_OPERATIONS.includes(s as LedgerOperation)) {
    throw new RuleViolationError(
      'INVALID_LEDGER_OPERATION',
      `Operação de ledger inválida: "${s}".`,
    );
  }
  return s as LedgerOperation;
}

/** Quantidade de créditos: inteiro > 0 (§8.3 — contagem de sessões, nunca float). */
export function assertValidQuantity(n: number): number {
  if (!Number.isInteger(n) || n <= 0) {
    throw new RuleViolationError('INVALID_CREDIT_QUANTITY', 'Quantidade deve ser inteiro > 0.');
  }
  return n;
}

export function assertValidReason(s: string | null | undefined): string {
  const trimmed = (s ?? '').trim();
  if (trimmed.length < 3 || trimmed.length > 200) {
    throw new RuleViolationError('INVALID_CREDIT_REASON', 'Motivo deve ter 3 a 200 caracteres.');
  }
  return trimmed;
}

/** Chave de idempotência de concessão (F2.3): `grant:<purchase_id>`. */
export function grantKeyForPurchase(purchaseId: string): string {
  return `grant:${purchaseId}`;
}

/**
 * Actor do lançamento — string auditável e livre de PII:
 * `system:<job>` (jobs), `professional:<uuid>` (psicóloga), `purchase:<uuid>`
 * (reação a pagamento). Parseável em relatórios.
 */
export function systemActor(job: string): string {
  return `system:${job}`;
}

export function professionalActor(professionalId: string): string {
  return `professional:${professionalId}`;
}

export function purchaseActor(purchaseId: string): string {
  return `purchase:${purchaseId}`;
}
