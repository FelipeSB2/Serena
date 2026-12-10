import type { Database } from '../../shared-kernel/public-api';
import type { Professional, ProfessionalStatus } from '../domain/professional';
import type { ProfessionalRepository } from '../application/ports';

interface Row {
  id: string;
  user_id: string;
  display_name: string;
  registry_code: string | null;
  timezone: string;
  status: ProfessionalStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function toDomain(r: Row): Professional {
  return {
    id: r.id,
    userId: r.user_id,
    displayName: r.display_name,
    registryCode: r.registry_code,
    timezone: r.timezone,
    status: r.status,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

/** Implementação da porta sobre o schema `professionals` (tabela do próprio módulo). */
export class PgProfessionalsRepository implements ProfessionalRepository {
  constructor(private readonly db: Database) {}

  async insert(
    p: {
      id: string;
      userId: string;
      displayName: string;
      registryCode: string | null;
      timezone: string;
      status: ProfessionalStatus;
    },
    now: Date,
  ): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO professionals.professionals
         (id, user_id, display_name, registry_code, timezone, status, version, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,1,$7,$7)
       ON CONFLICT (user_id) DO NOTHING`,
      [p.id, p.userId, p.displayName, p.registryCode, p.timezone, p.status, now],
    );
    return res.rowCount === 1;
  }

  async findById(id: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM professionals.professionals WHERE id = $1`,
      [id],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async findByUserId(userId: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT * FROM professionals.professionals WHERE user_id = $1`,
      [userId],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async listActiveIds(): Promise<string[]> {
    const { rows } = await this.db.query<{ id: string }>(
      `SELECT id FROM professionals.professionals WHERE status = 'ACTIVE' ORDER BY created_at`,
    );
    return rows.map((r) => r.id);
  }

  async updateProfile(
    id: string,
    expectedVersion: number,
    patch: {
      displayName?: string;
      registryCode?: string | null;
      /** true = escrever registry_code mesmo quando null (limpar o campo). */
      registrySet?: boolean;
      timezone?: string;
    },
    now: Date,
  ) {
    const { rows } = await this.db.query<Row>(
      `UPDATE professionals.professionals SET
          display_name  = COALESCE($3, display_name),
          registry_code = CASE WHEN $7 THEN $4 ELSE registry_code END,
          timezone      = COALESCE($5, timezone),
          version       = version + 1,
          updated_at    = $2
        WHERE id = $1 AND version = $6
        RETURNING *`,
      [
        id,
        now,
        patch.displayName ?? null,
        patch.registryCode ?? null,
        patch.timezone ?? null,
        expectedVersion,
        patch.registrySet === true,
      ],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async setStatus(id: string, status: ProfessionalStatus, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE professionals.professionals SET status = $2, updated_at = $3 WHERE id = $1`,
      [id, status, now],
    );
  }
}
