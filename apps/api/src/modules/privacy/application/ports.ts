/**
 * privacy (M14) — portas. Privacy é FOLHA: nunca importa outro módulo de negócio;
 * os PersonalDataProvider são injetados pelo composition root (disciplina
 * ADR-0005 §7 — mesmos nomes LITERAIS, zero SQL cruzado entre módulos).
 */
import type {
  AnonymizeResult,
  ConsentDocument,
  ConsentOrigin,
  ConsentRecord,
  DataSubjectRequest,
  ExportResult,
  ProviderReport,
  RequestKind,
} from '../domain/privacy';

/**
 * Adapter de um módulo com dado pessoal. `anonymize` PRESERVA registros
 * financeiros e de atendimento exigidos por obrigação legal, removendo
 * identificadores pessoais (invariante do M14); a ORDEM de execução é
 * responsabilidade do composition root (notifications → patients → identity).
 */
export interface PersonalDataProvider {
  /** Chave estável da seção no resultado (ex.: `identity`). */
  key: string;
  export(patientId: string): Promise<unknown>;
  anonymize(patientId: string): Promise<ProviderReport>;
}

export interface PrivacyRepository {
  insertConsent(input: {
    patientId: string;
    document: ConsentDocument;
    version: number;
    origin: ConsentOrigin;
    acceptedAt: Date;
  }): Promise<ConsentRecord>;

  /** Ignora re-aceite da mesma versão (UNIQUE) devolvendo a linha existente. */
  listConsents(patientId: string): Promise<ConsentRecord[]>;

  insertRequest(input: {
    patientId: string;
    kind: RequestKind;
    requestedBy: string;
    requestedAt: Date;
  }): Promise<DataSubjectRequest>;

  completeRequest(id: string, result: ExportResult | AnonymizeResult, at: Date): Promise<void>;

  failRequest(id: string, error: string, at: Date): Promise<void>;

  listRequests(patientId?: string): Promise<DataSubjectRequest[]>;

  findRequest(id: string): Promise<DataSubjectRequest | null>;
}

/** Guarda da anonimização: sessões vivas do titular (qualquer tenant, D-09). */
export interface LiveSessionsGuard {
  hasLiveSessions(patientId: string): Promise<boolean>;
}
