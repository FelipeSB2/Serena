/**
 * ÚNICO ponto importável do purchases pelos outros módulos e pelo composition root (P4).
 * M05 (F2.3): compra com snapshot imutável de termos + reação idempotente ao pagamento.
 * Plano: docs/plans/2026-12-10-fase2-payments.md
 */
export {
  PURCHASE_STATUSES,
  canTransition,
  assertPurchaseStatus,
  packageExpiry,
  paymentDeadline,
  assertValidSnapshot,
} from './domain/purchase';
export type { Purchase, PurchaseStatus, PurchaseTermsSnapshot } from './domain/purchase';
export { PURCHASE_REQUESTED } from './application/request-purchase';
export type { PurchaseRequestedPayload } from './application/request-purchase';
export { RequestPurchase } from './application/request-purchase';
export {
  PURCHASE_ACTIVATED,
  PURCHASE_CLOSED,
  OnPaymentChanged,
} from './application/on-payment-changed';
export type {
  PurchaseActivatedPayload,
  PurchaseClosedPayload,
} from './application/on-payment-changed';
export { PURCHASE_REFUNDED, HandleRefund } from './application/handle-refund';
export type { PurchaseRefundedPayload } from './application/handle-refund';
export { PURCHASE_EXPIRED_EVENT, ExpireDuePurchases } from './application/expire-due-purchases';
export type { PurchaseExpiredPayload } from './application/expire-due-purchases';
export {
  PURCHASE_PENDING_EXPIRY_WARNING,
  WarnDuePurchases,
} from './application/warn-due-purchases';
export type { PurchasePendingExpiryWarningPayload } from './application/warn-due-purchases';
export {
  PACKAGE_NEAR_EXPIRY,
  WarnNearExpiryPurchases,
} from './application/warn-near-expiry-purchases';
export type { PackageNearExpiryPayload } from './application/warn-near-expiry-purchases';
export { ListPurchases } from './application/list-purchases';
export type { PurchaseListFilters, PurchasesRepository } from './application/ports';
export { PURCHASES_TOKENS } from './interface/tokens';
export { PurchasesModule } from './purchases.module';
export { PgPurchasesRepository } from './infrastructure/pg-purchases-repository';
