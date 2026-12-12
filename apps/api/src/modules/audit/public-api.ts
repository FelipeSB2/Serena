/** ÚNICO ponto importável do audit (M12, F4.1) pelos outros módulos. */
export { AUDIT_TOKENS } from './interface/tokens';
export { AuditModule } from './audit.module';
export type { AuditRecorder, AuditListFilter, AuditListResult } from './application/ports';
export type { AuditRecordInput, AuditActorInput, AuditEntry } from './domain/entry';
export { RecordAudit } from './application/record-audit';
export { PgAuditRepository } from './infrastructure/pg-audit-repository';
export { GetAuditTrail } from './application/get-audit-trail';
export { VerifyAuditChain } from './application/verify-chain';
export {
  registerAuditJobEventHandlers,
  CREDITS_EXPIRED_EVENT,
  PURCHASE_EXPIRED_EVENT,
  PURCHASE_PENDING_EXPIRY_WARNING_EVENT,
} from './application/on-job-events';
