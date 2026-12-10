/**
 * ÚNICO ponto importável do identity pelos outros módulos (P4).
 * A F1.2/F1.3 acrescentam verificação de e-mail e 2FA (docs/plans/2026-12-10-fase1-identity.md).
 */
export { ROLES } from './domain/role';
export type { Role, Actor } from './domain/role';
export type { UserAccount, UserStatus } from './domain/user';
export { normalizeEmail } from './domain/user';
export {
  assertAcceptablePassword,
  PASSWORD_MIN_LENGTH,
  PASSWORD_MAX_LENGTH,
} from './domain/password-policy';
export { lockDurationFor, LOCKOUT_STEPS } from './domain/lockout-policy';
export { USER_REGISTERED } from './application/register';
export { PASSWORD_RESET_REQUESTED } from './application/request-password-reset';
export { EMAIL_VERIFICATION_REQUESTED } from './application/send-email-verification';
export type {
  IdentityRepository,
  PasswordHasher,
  IssuedSession,
  TenantDirectory,
} from './application/ports';
export { SessionService } from './application/session';
export { AuthGuard, RequireRole } from './interface/auth.guard';
export { IDENTITY_TOKENS } from './interface/tokens';
export { IdentityModule } from './identity.module';
export type { IdentityModuleOptions } from './identity.module';

/**
 * Adapters exportados para o composition root (precedente: canais de e-mail do
 * notifications). O seed CLI (F1.4) monta os componentes reais fora do Nest.
 */
export { PgIdentityRepository } from './infrastructure/pg-identity-repository';
export { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher';

/**
 * Diretório de contatos (usado pelo `notifications` via porta estrutural
 * `RecipientDirectory` — ADR-0005 §7; a ligação acontece no composition root).
 */
export interface ContactDirectory {
  getContactEmail(userId: string): Promise<string | null>;
}
