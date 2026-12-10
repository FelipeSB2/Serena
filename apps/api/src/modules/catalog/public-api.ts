/**
 * ÚNICO ponto importável do catalog pelos outros módulos e pelo composition root (P4).
 * F1.6 cria os modelos de pacote (M04) — docs/plans/2026-12-10-fase1-catalog.md.
 */
export { TEMPLATE_STATUSES } from './domain/package-template';
export type { PackageTemplate, PackageTerms, TemplateStatus } from './domain/package-template';
export {
  assertValidTemplateName,
  assertValidSessions,
  assertValidSessionDuration,
  assertValidPrice,
  assertValidValidityDays,
  toPackageTerms,
} from './domain/package-template';
export { PACKAGE_TEMPLATE_CHANGED } from './application/create-template';
export type { TemplateChange } from './application/create-template';
export { CreateTemplate } from './application/create-template';
export { UpdateTemplate } from './application/update-template';
export { ListTemplates } from './application/list-templates';
export type { CatalogRepository, TemplateTermsReader } from './application/ports';
export { CATALOG_TOKENS } from './interface/tokens';
export { CatalogModule } from './catalog.module';
export { PgCatalogRepository } from './infrastructure/pg-catalog-repository';
