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
  REPOSITORY: Symbol('IdentityRepository'),
  COOKIE_SECURE: Symbol('CookieSecure'),
} as const;
