/** Tokens DI do cancellation-policy (padrão: um por use case + repositório). */
export const CANCELLATION_POLICY_TOKENS = {
  REPOSITORY: Symbol('CancellationPolicyRepository'),
  UPDATE: Symbol('UpdatePolicy'),
} as const;
