/** Tokens DI do credits (padrão: um por use case + repositório + job). */
export const CREDITS_TOKENS = {
  REPOSITORY: Symbol('CreditsRepository'),
  GRANT: Symbol('GrantCredits'),
  REVOKE: Symbol('RevokeCredits'),
  BALANCE: Symbol('GetBalance'),
  HISTORY: Symbol('GetHistory'),
  ADJUST: Symbol('ManualAdjust'),
  EXPIRE_DUE: Symbol('ExpireDueLots'),
} as const;
