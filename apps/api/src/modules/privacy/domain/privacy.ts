/**
 * privacy (M14) — domínio PURO: tipos do consentimento e dos direitos do titular.
 * Extensibilidade: cada módulo com dado pessoal registra um PersonalDataProvider
 * (`export`/`anonymize`) — um módulo novo entra na LGPD implementando a interface,
 * sem alterar privacy (spec §7 M14).
 */

/** Documentos de consentimento versionados (a publicação é pendência do usuário). */
export const CONSENT_DOCUMENTS = ['terms-of-use', 'privacy-policy'] as const;
export type ConsentDocument = (typeof CONSENT_DOCUMENTS)[number];

export const CONSENT_ORIGINS = ['SELF_SIGNUP', 'INVITE', 'ADMIN'] as const;
export type ConsentOrigin = (typeof CONSENT_ORIGINS)[number];

export interface ConsentRecord {
  id: string;
  patientId: string;
  document: ConsentDocument;
  version: number;
  origin: ConsentOrigin;
  acceptedAt: Date;
}

export const REQUEST_KINDS = ['EXPORT', 'ANONYMIZE'] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export type RequestStatus = 'PENDING' | 'COMPLETED' | 'FAILED';

export interface DataSubjectRequest {
  id: string;
  patientId: string;
  kind: RequestKind;
  status: RequestStatus;
  requestedBy: string;
  requestedAt: Date;
  completedAt: Date | null;
  result: unknown;
}

/** Relato de um provider sobre a anonimização (vai no resultado da requisição). */
export interface ProviderReport {
  key: string;
  changed: number;
  detail: string;
}

/** Resultado completo persistido em `data_subject_requests.result`. */
export interface ExportResult {
  kind: 'EXPORT';
  generatedAt: string;
  patientId: string;
  sections: Record<string, unknown>;
}

export interface AnonymizeResult {
  kind: 'ANONYMIZE';
  completedAt: string;
  patientId: string;
  providers: ProviderReport[];
}
