/**
 * ÚNICO ponto importável do professionals pelos outros módulos e pelo composition root (P4).
 * F1.4 cria o tenant (M02) — docs/plans/2026-12-10-fase1-professionals.md.
 */
export { PROFESSIONAL_STATUSES, DEFAULT_TIMEZONE } from './domain/professional';
export type { Professional, ProfessionalStatus, TenantContext } from './domain/professional';
export {
  isValidIanaTimezone,
  assertValidTimezone,
  assertValidDisplayName,
  normalizeRegistryCode,
} from './domain/professional';
export { PROFESSIONAL_CREATED } from './application/create-professional';
export { PROFESSIONAL_TIMEZONE_CHANGED } from './application/update-professional';
export type { ProfessionalRepository, UserDirectory } from './application/ports';
export { CreateProfessional } from './application/create-professional';
export { GetProfessional, assertProfessionalActive } from './application/get-professional';
export { UpdateOwnProfessional } from './application/update-professional';
export { PROFESSIONALS_TOKENS } from './interface/tokens';
export { ProfessionalsModule } from './professionals.module';
export type { ProfessionalsModuleOptions } from './professionals.module';
export { PgProfessionalsRepository } from './infrastructure/pg-professionals-repository';
