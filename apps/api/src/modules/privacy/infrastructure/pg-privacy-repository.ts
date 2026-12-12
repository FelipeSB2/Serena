/**
 * privacy (M14, F6.2) — repositório PG dos consentimentos e das requisições
 * do titular. Deliberadamente SEM update/delete de consentimentos (trilha do
 * aceite): novo aceite = nova linha.
 */
import type { Database } from '../../shared-kernel/public-api';
import type { IdGenerator } from '../../shared-kernel/public-api';
import type {
  AnonymizeResult,
  ConsentDocument,
  ConsentOrigin,
  ConsentRecord,
  DataSubjectRequest,
  ExportResult,
  RequestKind,
  RequestStatus,
} from '../domain/privacy';
import type { PrivacyRepository } from '../application/ports';

interface ConsentRow {
  id: string;
  patient_id: string;
  document: ConsentDocument;
  version: number;
  origin: ConsentOrigin;
  accepted_at: Date;
}

interface RequestRow {
  id: string;
  patient_id: string;
  kind: RequestKind;
  status: RequestStatus;
  requested_by: string;
  requested_at: Date;
  completed_at: Date | null;
  result: unknown;
}

function toConsent(r: ConsentRow): ConsentRecord {
  return {
    id: r.id,
    patientId: r.patient_id,
    document: r.document,
    version: r.version,
    origin: r.origin,
    acceptedAt: r.accepted_at,
  };
}

function toRequest(r: RequestRow): DataSubjectRequest {
  return {
    id: r.id,
    patientId: r.patient_id,
    kind: r.kind,
    status: r.status,
    requestedBy: r.requested_by,
    requestedAt: r.requested_at,
    completedAt: r.completed_at,
    result: r.result ?? null,
  };
}

export class PgPrivacyRepository implements PrivacyRepository {
  constructor(
    private readonly db: Database,
    private readonly ids: IdGenerator,
  ) {}

  async insertConsent(input: {
    patientId: string;
    document: ConsentDocument;
    version: number;
    origin: ConsentOrigin;
    acceptedAt: Date;
  }): Promise<ConsentRecord> {
    const { rows } = await this.db.query<ConsentRow>(
      `INSERT INTO privacy.consents (id, patient_id, document, version, origin, accepted_at, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $6)
        ON CONFLICT (patient_id, document, version) DO NOTHING
        RETURNING id, patient_id, document, version, origin, accepted_at`,
      [
        this.ids.next(),
        input.patientId,
        input.document,
        input.version,
        input.origin,
        input.acceptedAt,
      ],
    );
    if (rows[0]) return toConsent(rows[0]);
    // Conflito: devolve a linha existente (re-aceite da mesma versão é o mesmo fato).
    const existing = await this.db.query<ConsentRow>(
      `SELECT id, patient_id, document, version, origin, accepted_at
         FROM privacy.consents
        WHERE patient_id = $1 AND document = $2 AND version = $3`,
      [input.patientId, input.document, input.version],
    );
    if (!existing.rows[0]) throw new Error('consentimento sumiu após conflito de UNIQUE');
    return toConsent(existing.rows[0]);
  }

  async listConsents(patientId: string): Promise<ConsentRecord[]> {
    const { rows } = await this.db.query<ConsentRow>(
      `SELECT id, patient_id, document, version, origin, accepted_at
         FROM privacy.consents WHERE patient_id = $1
        ORDER BY accepted_at DESC`,
      [patientId],
    );
    return rows.map(toConsent);
  }

  async insertRequest(input: {
    patientId: string;
    kind: RequestKind;
    requestedBy: string;
    requestedAt: Date;
  }): Promise<DataSubjectRequest> {
    const { rows } = await this.db.query<RequestRow>(
      `INSERT INTO privacy.data_subject_requests
         (id, patient_id, kind, status, requested_by, requested_at)
        VALUES ($1, $2, $3, 'PENDING', $4, $5)
        RETURNING id, patient_id, kind, status, requested_by, requested_at, completed_at, result`,
      [this.ids.next(), input.patientId, input.kind, input.requestedBy, input.requestedAt],
    );
    return toRequest(rows[0]!);
  }

  async completeRequest(
    id: string,
    result: ExportResult | AnonymizeResult,
    at: Date,
  ): Promise<void> {
    await this.db.query(
      `UPDATE privacy.data_subject_requests
          SET status = 'COMPLETED', result = $2::jsonb, completed_at = $3, error = NULL
        WHERE id = $1`,
      [id, JSON.stringify(result), at],
    );
  }

  async failRequest(id: string, error: string, at: Date): Promise<void> {
    await this.db.query(
      `UPDATE privacy.data_subject_requests
          SET status = 'FAILED', error = $2, completed_at = $3
        WHERE id = $1`,
      [id, error, at],
    );
  }

  async listRequests(patientId?: string): Promise<DataSubjectRequest[]> {
    const { rows } = await this.db.query<RequestRow>(
      `SELECT id, patient_id, kind, status, requested_by, requested_at, completed_at, result
         FROM privacy.data_subject_requests
        ${patientId ? 'WHERE patient_id = $1' : ''}
        ORDER BY requested_at DESC LIMIT 100`,
      patientId ? [patientId] : [],
    );
    return rows.map(toRequest);
  }

  async findRequest(id: string): Promise<DataSubjectRequest | null> {
    const { rows } = await this.db.query<RequestRow>(
      `SELECT id, patient_id, kind, status, requested_by, requested_at, completed_at, result
         FROM privacy.data_subject_requests WHERE id = $1`,
      [id],
    );
    return rows[0] ? toRequest(rows[0]) : null;
  }
}
