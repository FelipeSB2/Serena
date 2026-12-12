/** Tokens DI do privacy (padrão: um por use case + repositório + documentos). */
export const PRIVACY_TOKENS = {
  DOCUMENTS: Symbol('PrivacyDocuments'),
  REPOSITORY: Symbol('PrivacyRepository'),
  GET_CONSENTS: Symbol('GetConsents'),
  RECORD_CONSENT: Symbol('RecordConsent'),
  CREATE_REQUEST: Symbol('CreateDataSubjectRequest'),
  GET_REQUESTS: Symbol('GetDataSubjectRequests'),
  LIVE_SESSIONS_GUARD: Symbol('LiveSessionsGuard'),
  PERSONAL_DATA_PROVIDERS: Symbol('PersonalDataProviders'),
} as const;
