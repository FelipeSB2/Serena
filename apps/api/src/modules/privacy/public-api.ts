/** privacy (M14) — fronteira pública do módulo (F6.2, LGPD). */
export { PRIVACY_TOKENS } from './interface/tokens';
export type { PrivacyModuleOptions } from './privacy.module';
export { PrivacyModule } from './privacy.module';
export type {
  PersonalDataProvider,
  PrivacyRepository,
  LiveSessionsGuard,
} from './application/ports';
export { OnPatientRegistered, PATIENT_REGISTERED_EVENT } from './application/record-consent';
export type { ProviderReport } from './domain/privacy';
export type { ConsentDocument, ConsentOrigin, RequestKind } from './domain/privacy';
export type {
  ConsentRecord,
  DataSubjectRequest,
  ExportResult,
  AnonymizeResult,
} from './domain/privacy';
export { CONSENT_DOCUMENTS, REQUEST_KINDS } from './domain/privacy';
