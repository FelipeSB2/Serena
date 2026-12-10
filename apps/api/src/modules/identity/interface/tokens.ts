/** Tokens de DI do identity (ADR-0001 §3: injeção sempre explícita, sem emitDecoratorMetadata). */
export const IDENTITY_TOKENS = {
  REGISTER: Symbol('Register'),
  LOGIN: Symbol('Login'),
  SESSIONS: Symbol('SessionService'),
  REQUEST_RESET: Symbol('RequestPasswordReset'),
  RESET: Symbol('ResetPassword'),
  CHANGE_PASSWORD: Symbol('ChangePassword'),
  VERIFY_EMAIL: Symbol('VerifyEmail'),
  SEND_EMAIL_VERIFICATION: Symbol('SendEmailVerification'),
  START_2FA_SETUP: Symbol('StartTwoFaSetup'),
  ACTIVATE_2FA: Symbol('ActivateTwoFa'),
  CHALLENGE_2FA: Symbol('CompleteTwoFaChallenge'),
  DISABLE_2FA: Symbol('DisableTwoFa'),
  REGENERATE_RECOVERY: Symbol('RegenerateRecoveryCodes'),
  REPOSITORY: Symbol('IdentityRepository'),
  SECRET_BOX: Symbol('TotpSecretBox'),
  COOKIE_SECURE: Symbol('CookieSecure'),
} as const;
