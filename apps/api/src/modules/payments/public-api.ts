/**
 * ÚNICO ponto importável do payments pelos outros módulos e pelo composition root (P4).
 * M06 (F2.1): registro e ciclo de vida dos pagamentos; provider manual no MVP.
 * Plano: docs/plans/2026-12-10-fase2-payments.md
 */
export {
  PAYMENT_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_KINDS,
  PAYMENT_REFERENCE_TYPES,
  DEFAULT_MANUAL_INSTRUCTIONS,
  canTransition,
} from './domain/payment';
export type {
  Payment,
  PaymentStatus,
  PaymentMethod,
  PaymentKind,
  PaymentReferenceType,
} from './domain/payment';
export { PAYMENT_CHANGED } from './application/create-payment';
export type { PaymentChange, PaymentChangedPayload } from './application/create-payment';
export { CreatePayment } from './application/create-payment';
export { ConfirmPayment, loadOwnPayment } from './application/confirm-payment';
export { RejectPayment } from './application/reject-payment';
export { CancelPayment } from './application/cancel-payment';
export { RefundPayment } from './application/refund-payment';
export { ListPayments } from './application/list-payments';
export type { PaymentListFilters, PaymentsRepository } from './application/ports';
export { PAYMENTS_TOKENS } from './interface/tokens';
export { PaymentsModule } from './payments.module';
export { PgPaymentsRepository } from './infrastructure/pg-payments-repository';
