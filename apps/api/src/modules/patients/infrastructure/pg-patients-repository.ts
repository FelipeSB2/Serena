import type { Database } from '../../shared-kernel/public-api';
import type { Patient, PatientStatus } from '../domain/patient';
import type { PatientRepository } from '../application/ports';

interface Row {
  id: string;
  professional_id: string;
  user_id: string | null;
  full_name: string;
  email: string;
  phone: string | null;
  cpf_enc: Buffer | null;
  birth_date: Date | string | null;
  status: PatientStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function toDomain(r: Row): Patient {
  return {
    id: r.id,
    professionalId: r.professional_id,
    userId: r.user_id,
    fullName: r.full_name,
    email: r.email,
    phone: r.phone,
    cpfEnc: r.cpf_enc,
    birthDate: r.birth_date
      ? typeof r.birth_date === 'string'
        ? r.birth_date
        : r.birth_date.toISOString().slice(0, 10)
      : null,
    status: r.status,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Implementação da porta sobre o schema `patients` (tabela do próprio módulo). */
export class PgPatientsRepository implements PatientRepository {
  constructor(private readonly db: Database) {}

  async insert(
    p: {
      id: string;
      professionalId: string;
      userId: string | null;
      fullName: string;
      email: string;
      phone: string | null;
      cpfEnc: Buffer | null;
      cpfBlind: string | null;
      birthDate: string | null;
      status: PatientStatus;
    },
    now: Date,
  ): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO patients.patients
         (id, professional_id, user_id, full_name, email, phone, cpf_enc, cpf_blind,
          birth_date, status, version, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,1,$11,$11)
       ON CONFLICT (professional_id, lower(email)) DO NOTHING`,
      [
        p.id,
        p.professionalId,
        p.userId,
        p.fullName,
        p.email,
        p.phone,
        p.cpfEnc,
        p.cpfBlind,
        p.birthDate,
        p.status,
        now,
      ],
    );
    return res.rowCount === 1;
  }

  async claimOfflinePatient(
    tenantId: string,
    email: string,
    userId: string,
    now: Date,
  ): Promise<Patient | null> {
    const { rows } = await this.db.query<Row>(
      `UPDATE patients.patients SET user_id = $3, updated_at = $4
        WHERE professional_id = $1 AND lower(email) = lower($2) AND user_id IS NULL
        RETURNING *`,
      [tenantId, email, userId, now],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async findById(id: string) {
    const { rows } = await this.db.query<Row>(`SELECT * FROM patients.patients WHERE id = $1`, [
      id,
    ]);
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async findByUserAndTenant(userId: string, tenantId: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM patients.patients WHERE user_id = $1 AND professional_id = $2`,
      [userId, tenantId],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async findLatestByUser(userId: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM patients.patients WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [userId],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async search(
    tenantId: string,
    filter: { q?: string; status?: PatientStatus },
    limit: number,
    offset: number,
  ) {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM patients.patients
        WHERE professional_id = $1
          AND ($2::text IS NULL OR (lower(full_name) LIKE '%' || lower($2) || '%' OR lower(email) LIKE '%' || lower($2) || '%'))
          AND ($3::text IS NULL OR status = $3::text)
        ORDER BY created_at DESC
        LIMIT $4 OFFSET $5`,
      [tenantId, filter.q ?? null, filter.status ?? null, limit, offset],
    );
    return rows.map(toDomain);
  }

  async countByTenant(tenantId: string, filter: { q?: string; status?: PatientStatus }) {
    const res = await this.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM patients.patients
        WHERE professional_id = $1
          AND ($2::text IS NULL OR (lower(full_name) LIKE '%' || lower($2) || '%' OR lower(email) LIKE '%' || lower($2) || '%'))
          AND ($3::text IS NULL OR status = $3::text)`,
      [tenantId, filter.q ?? null, filter.status ?? null],
    );
    return res.rows[0]?.n ?? 0;
  }

  async updateProfile(
    id: string,
    expectedVersion: number,
    patch: {
      fullName?: string;
      phone?: string | null;
      phoneSet?: boolean;
      birthDate?: string | null;
      birthDateSet?: boolean;
      cpfEnc?: Buffer | null;
      cpfBlind?: string | null;
      cpfSet?: boolean;
    },
    now: Date,
  ) {
    const { rows } = await this.db.query<Row>(
      `UPDATE patients.patients SET
          full_name  = COALESCE($3, full_name),
          phone      = CASE WHEN $9 THEN $4 ELSE phone END,
          birth_date = CASE WHEN $10 THEN $5 ELSE birth_date END,
          cpf_enc    = CASE WHEN $11 THEN $6 ELSE cpf_enc END,
          cpf_blind  = CASE WHEN $11 THEN $7 ELSE cpf_blind END,
          version    = version + 1,
          updated_at = $2
        WHERE id = $1 AND version = $8
        RETURNING *`,
      [
        id,
        now,
        patch.fullName ?? null,
        patch.phone ?? null,
        patch.birthDate ?? null,
        patch.cpfEnc ?? null,
        patch.cpfBlind ?? null,
        expectedVersion,
        patch.phoneSet === true,
        patch.birthDateSet === true,
        patch.cpfSet === true,
      ],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async setStatus(
    id: string,
    expectedVersion: number,
    status: PatientStatus,
    now: Date,
  ): Promise<Patient | null> {
    const { rows } = await this.db.query<Row>(
      `UPDATE patients.patients SET status = $3, version = version + 1, updated_at = $4
        WHERE id = $1 AND version = $2
        RETURNING *`,
      [id, expectedVersion, status, now],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }
}
