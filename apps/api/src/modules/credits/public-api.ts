/**
 * ÚNICO ponto importável do credits pelos outros módulos e pelo composition root (P4).
 * M07 (F2.2): lotes com validade (D-03) + ledger append-only com conservação.
 * Plano: docs/plans/2026-12-10-fase2-payments.md
 */
export {
  CREDIT_ORIGINS,
  LEDGER_OPERATIONS,
  assertCreditOrigin,
  assertLedgerOperation,
  assertValidQuantity,
  assertValidReason,
  grantKeyForPurchase,
  systemActor,
  professionalActor,
  purchaseActor,
} from './domain/credit';
export type {
  CreditLot,
  LedgerEntry,
  LedgerOperation,
  CreditOrigin,
  CreditBalance,
} from './domain/credit';
export { CREDITS_GRANTED, GrantRaceLostError, actorForPurchase } from './application/grant-credits';
export type { CreditsGrantedPayload } from './application/grant-credits';
export { CREDITS_EXPIRED } from './application/expire-due-lots';
export type { CreditsExpiredPayload } from './application/expire-due-lots';
export { CREDITS_REVOKED, RevokeCredits } from './application/revoke-credits';
export type { CreditsRevokedPayload } from './application/revoke-credits';
export { GrantCredits } from './application/grant-credits';
export { ReserveCredits } from './application/reserve-credits';
export { ReleaseCredits } from './application/release-credits';
export type { ReleaseOutcome } from './application/release-credits';
export { ConsumeCredits } from './application/consume-credits';
export { CompensateCredits } from './application/compensate-credits';
export type { CompensateKind, CompensateOutcome } from './application/compensate-credits';
export { GetBalance, GetHistory } from './application/get-balance';
export { ManualAdjust } from './application/manual-adjust';
export { ExpireDueLots } from './application/expire-due-lots';
export type { CreditsRepository, ExpiredLotMove } from './application/ports';
export { CREDITS_TOKENS } from './interface/tokens';
export { CreditsModule } from './credits.module';
export { PgCreditsRepository } from './infrastructure/pg-credits-repository';
