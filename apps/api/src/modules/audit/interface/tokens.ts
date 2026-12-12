/** Tokens DI do audit (M12, F4.1). RECORDER é o token cross-módulo: casos de
 *  uso administrativos de OUTROS módulos o injetam para gravar a trilha. */
export const AUDIT_TOKENS = {
  RECORDER: Symbol('AuditRecorder'),
  REPOSITORY: Symbol('AuditRepository'),
  TRAIL: Symbol('GetAuditTrail'),
  VERIFY_CHAIN: Symbol('VerifyAuditChain'),
} as const;
