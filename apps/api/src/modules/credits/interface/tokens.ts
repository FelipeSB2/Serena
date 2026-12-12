/** Tokens DI do credits (padrão: um por use case + repositório + job). */
export const CREDITS_TOKENS = {
  REPOSITORY: Symbol('CreditsRepository'),
  GRANT: Symbol('GrantCredits'),
  REVOKE: Symbol('RevokeCredits'),
  BALANCE: Symbol('GetBalance'),
  HISTORY: Symbol('GetHistory'),
  ADJUST: Symbol('ManualAdjust'),
  EXPIRE_DUE: Symbol('ExpireDueLots'),
  // F3.3 — movimentos ligados a agendamento (§9.2/§9.4), usados pelo scheduling.
  RESERVE: Symbol('ReserveCredits'),
  RELEASE: Symbol('ReleaseCredits'),
  CONSUME: Symbol('ConsumeCredits'),
  COMPENSATE: Symbol('CompensateCredits'),
} as const;
