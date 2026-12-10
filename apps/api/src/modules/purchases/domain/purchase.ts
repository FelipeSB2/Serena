/**
 * Entidade `Purchase` (M05, F2.3) e a máquina de estados da compra.
 * O snapshot de termos é imutável após o aceite: o que foi contratado não muda
 * quando o modelo do catálogo é editado depois (§7/M05).
 * Plano: docs/plans/2026-12-10-fase2-payments.md (§3, §4)
 */
import { RuleViolationError } from '../../shared-kernel/public-api';

export const PURCHASE_STATUSES = [
  'PENDING_PAYMENT',
  'ACTIVE',
  'EXHAUSTED',
  'EXPIRED',
  'CANCELLED',
  'REJECTED',
  'REFUNDED',
] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];

export interface Purchase {
  id: string;
  professionalId: string;
  patientId: string;
  templateId: string;
  termsSnapshot: PurchaseTermsSnapshot;
  termsAcceptedAt: Date;
  status: PurchaseStatus;
  activatedAt: Date | null;
  expiresAt: Date | null;
  cancelledAt: Date | null;
  rejectedAt: Date | null;
  refundedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Espelho do `PackageTerms` do catálogo (M04) congelado no aceite — os campos são
 * os mesmos; a cópia é intencional: purchases não pode ser quebrado por mudança
 * de shape do catálogo após compras existentes (contrato histórico).
 */
export interface PurchaseTermsSnapshot {
  templateId: string;
  templateVersion: number;
  name: string;
  sessions: number;
  sessionDurationMin: number;
  totalPriceCents: number;
  validityDays: number;
  issuedAt: string;
}

/** Transições (§7/M05): pendente resolve; ativa se esgota/expira/estorna. */
const TRANSITIONS: Readonly<Record<PurchaseStatus, readonly PurchaseStatus[]>> = {
  PENDING_PAYMENT: ['ACTIVE', 'CANCELLED', 'REJECTED', 'EXPIRED'],
  ACTIVE: ['EXHAUSTED', 'EXPIRED', 'REFUNDED'],
  EXHAUSTED: [],
  EXPIRED: [],
  CANCELLED: [],
  REJECTED: [],
  REFUNDED: [],
};

export function canTransition(from: PurchaseStatus, to: PurchaseStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function assertPurchaseStatus(s: string): PurchaseStatus {
  if (!PURCHASE_STATUSES.includes(s as PurchaseStatus)) {
    throw new RuleViolationError('INVALID_PURCHASE_STATUS', `Situação de compra inválida: "${s}".`);
  }
  return s as PurchaseStatus;
}

/** Validade do pacote (D-03): confirmação do pagamento + validityDays do snapshot. */
export function packageExpiry(activatedAt: Date, snapshot: PurchaseTermsSnapshot): Date {
  return new Date(activatedAt.getTime() + snapshot.validityDays * 24 * 60 * 60 * 1000);
}

/** Data-limite de pagamento da compra pendente (D-13): aceite + dias configuráveis. */
export function paymentDeadline(acceptedAt: Date, pendingExpiryDays: number): Date {
  return new Date(acceptedAt.getTime() + pendingExpiryDays * 24 * 60 * 60 * 1000);
}

/** Snapshot coerente: os campos obrigatórios do contrato comercial existem e sanos. */
export function assertValidSnapshot(s: PurchaseTermsSnapshot): PurchaseTermsSnapshot {
  if (
    !s.templateId ||
    !Number.isInteger(s.templateVersion) ||
    s.templateVersion < 1 ||
    typeof s.name !== 'string' ||
    !Number.isInteger(s.sessions) ||
    s.sessions < 1 ||
    !Number.isInteger(s.sessionDurationMin) ||
    s.sessionDurationMin < 1 ||
    !Number.isInteger(s.totalPriceCents) ||
    s.totalPriceCents < 0 ||
    !Number.isInteger(s.validityDays) ||
    s.validityDays < 1 ||
    typeof s.issuedAt !== 'string'
  ) {
    throw new RuleViolationError('INVALID_TERMS_SNAPSHOT', 'Snapshot de termos inválido.');
  }
  return s;
}
