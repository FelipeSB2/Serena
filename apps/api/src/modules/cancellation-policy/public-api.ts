/**
 * ÚNICO ponto importável do cancellation-policy pelos outros módulos e pelo
 * composition root (P4). M10 (F3.2): política versionada + evaluate puro.
 * Plano: docs/plans/2026-12-11-fase3-agendamento.md
 */
export {
  DEFAULT_CANCELLATION_POLICY,
  POLICY_BOUNDS,
  defaultPolicyFor,
  evaluate,
  validatePolicyUpdate,
} from './domain/policy';
export type {
  CancellationPolicy,
  CreditOutcome,
  PolicyActionKind,
  PolicyDecision,
  PolicyInitiator,
  PolicyUpdateInput,
} from './domain/policy';
export { CANCELLATION_POLICY_CHANGED } from './application/update-policy';
export { UpdatePolicy } from './application/update-policy';
export type { CancellationPolicyRepository } from './application/ports';
export { CANCELLATION_POLICY_TOKENS } from './interface/tokens';
export { CancellationPolicyModule } from './cancellation-policy.module';
export { PgCancellationPolicyRepository } from './infrastructure/pg-cancellation-policy-repository';
