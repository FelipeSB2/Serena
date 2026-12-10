/**
 * Entidade `Payment` (M06, F2.1) e a máquina de estados de pagamento.
 * Plano: docs/plans/2026-12-10-fase2-payments.md (Fase 2 do plano de desenvolvimento §7/M06).
 */
import { RuleViolationError } from '../../shared-kernel/public-api';

export const PAYMENT_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'REJECTED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const PAYMENT_METHODS = ['MANUAL'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_KINDS = ['CHARGE', 'PARTIAL_REFUND'] as const;
export type PaymentKind = (typeof PAYMENT_KINDS)[number];

export const PAYMENT_REFERENCE_TYPES = ['purchase'] as const;
export type PaymentReferenceType = (typeof PAYMENT_REFERENCE_TYPES)[number];

export interface Payment {
  id: string;
  professionalId: string;
  patientId: string;
  referenceType: PaymentReferenceType;
  referenceId: string;
  kind: PaymentKind;
  amountCents: number;
  currency: string;
  method: PaymentMethod;
  status: PaymentStatus;
  instructions: string;
  externalId: string | null;
  requestedAt: Date;
  confirmedAt: Date | null;
  confirmedBy: string | null;
  rejectedAt: Date | null;
  rejectedReason: string | null;
  cancelledAt: Date | null;
  refundedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Transições permitidas (§7/M06): PENDING → CONFIRMED|REJECTED|CANCELLED; CONFIRMED → REFUNDED. */
const TRANSITIONS: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  PENDING: ['CONFIRMED', 'REJECTED', 'CANCELLED'],
  CONFIRMED: ['REFUNDED'],
  REJECTED: [],
  CANCELLED: [],
  REFUNDED: [],
};

export function canTransition(from: PaymentStatus, to: PaymentStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertPaymentStatus(s: string): PaymentStatus {
  if (!PAYMENT_STATUSES.includes(s as PaymentStatus)) {
    throw new RuleViolationError(
      'INVALID_PAYMENT_STATUS',
      `Situação de pagamento inválida: "${s}".`,
    );
  }
  return s as PaymentStatus;
}

/** Invariantes do M06: valor inteiro em centavos ≥ 0 (§8.3 — nunca float). */
export function assertValidAmount(n: number): number {
  if (!Number.isInteger(n) || n < 0) {
    throw new RuleViolationError(
      'INVALID_PAYMENT_AMOUNT',
      'Valor deve ser inteiro em centavos ≥ 0.',
    );
  }
  return n;
}

export function assertPaymentMethod(m: string): PaymentMethod {
  if (!PAYMENT_METHODS.includes(m as PaymentMethod)) {
    throw new RuleViolationError('INVALID_PAYMENT_METHOD', `Forma de pagamento inválida: "${m}".`);
  }
  return m as PaymentMethod;
}

export function assertPaymentKind(k: string): PaymentKind {
  if (!PAYMENT_KINDS.includes(k as PaymentKind)) {
    throw new RuleViolationError('INVALID_PAYMENT_KIND', `Espécie de lançamento inválida: "${k}".`);
  }
  return k as PaymentKind;
}

export function assertPaymentReferenceType(t: string): PaymentReferenceType {
  if (!PAYMENT_REFERENCE_TYPES.includes(t as PaymentReferenceType)) {
    throw new RuleViolationError(
      'INVALID_PAYMENT_REFERENCE',
      `Referência de pagamento inválida: "${t}".`,
    );
  }
  return t as PaymentReferenceType;
}

export function assertValidInstructions(s: string | null | undefined): string {
  const trimmed = (s ?? '').trim();
  if (trimmed.length > 500) {
    throw new RuleViolationError(
      'INVALID_PAYMENT_INSTRUCTIONS',
      'Instruções de pagamento devem ter até 500 caracteres.',
    );
  }
  return trimmed;
}

export function assertValidRejectionReason(s: string | null | undefined): string {
  const trimmed = (s ?? '').trim();
  if (trimmed.length < 3 || trimmed.length > 200) {
    throw new RuleViolationError('INVALID_REJECTION_REASON', 'Motivo deve ter 3 a 200 caracteres.');
  }
  return trimmed;
}

/**
 * Instruções padrão do provider manual (MVP, §7/M06 "Portas"): a psicóloga confirma
 * o pagamento recebido. Por profissional configurável fica para as Fases 5–6/V2.
 */
export const DEFAULT_MANUAL_INSTRUCTIONS =
  'Pagamento combinado com a psicóloga — ela confirmará aqui assim que o receber.';
