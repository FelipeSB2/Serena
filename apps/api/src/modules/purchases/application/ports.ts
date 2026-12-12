/** Portas do módulo `purchases` (M05, F2.3). */
import type { Purchase, PurchaseStatus } from '../domain/purchase';

export interface PurchaseListFilters {
  status?: PurchaseStatus;
  patientId?: string;
}

export interface ActivatedPurchase {
  purchase: Purchase;
  /** false quando a compra já estava ativa (reentrega do evento) — sem novos efeitos. */
  changed: boolean;
}

export interface PurchasesRepository {
  insert(
    p: {
      id: string;
      professionalId: string;
      patientId: string;
      templateId: string;
      termsSnapshot: Purchase['termsSnapshot'];
      termsAcceptedAt: Date;
    },
    now: Date,
  ): Promise<void>;

  findById(id: string): Promise<Purchase | null>;

  /** UPDATE condicional PENDING_PAYMENT→ACTIVE com expires_at — a ativação idempotente. */
  activateIfPending(id: string, activatedAt: Date, expiresAt: Date): Promise<Purchase | null>;

  /** UPDATE condicional PENDING_PAYMENT→REJECTED/CANCELLED/EXPIRED. */
  rejectIfPending(id: string, now: Date): Promise<Purchase | null>;
  cancelIfPending(id: string, now: Date): Promise<Purchase | null>;
  expireIfPending(id: string, now: Date): Promise<Purchase | null>;

  /** UPDATE condicional ACTIVE→REFUNDED (D-04). */
  refundIfActive(id: string, now: Date): Promise<Purchase | null>;

  listByTenant(professionalId: string, filters: PurchaseListFilters): Promise<Purchase[]>;
  listByPatient(professionalId: string, patientId: string): Promise<Purchase[]>;

  /** Job D-13: pendentes cujo aceite venceu `deadline` — para expirar em lote. */
  findPendingDue(deadline: Date, limit: number): Promise<Purchase[]>;

  /** Job D-13 (aviso prévio): pendentes ainda não avisadas cujo aceite é <= `from`. */
  findPendingToWarn(from: Date, limit: number): Promise<Purchase[]>;

  /** Marca o aviso de expiração (UPDATE condicional em expiry_warned_at IS NULL). */
  markExpiryWarned(id: string, now: Date): Promise<Purchase | null>;

  /** F5.2 (§9.6 passo 5): compras ATIVAS cujos créditos vencem até `upto`. */
  findActiveExpiring(upto: Date, limit: number): Promise<Purchase[]>;
}
