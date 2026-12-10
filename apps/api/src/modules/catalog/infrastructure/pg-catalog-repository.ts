import type { Database } from '../../shared-kernel/public-api';
import type { PackageTemplate, TemplateStatus } from '../domain/package-template';
import type { CatalogRepository } from '../application/ports';

interface Row {
  id: string;
  professional_id: string;
  name: string;
  description: string;
  sessions: number;
  session_duration_min: number;
  total_price_cents: number;
  validity_days: number;
  status: TemplateStatus;
  version: number;
  created_at: Date;
  updated_at: Date;
}

function toDomain(r: Row): PackageTemplate {
  return {
    id: r.id,
    professionalId: r.professional_id,
    name: r.name,
    description: r.description,
    sessions: r.sessions,
    sessionDurationMin: r.session_duration_min,
    totalPriceCents: r.total_price_cents,
    validityDays: r.validity_days,
    status: r.status,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

const COLS = `id, professional_id, name, description, sessions, session_duration_min,
              total_price_cents, validity_days, status, version, created_at, updated_at`;

/** Implementação da porta sobre o schema `catalog` (tabela do próprio módulo). */
export class PgCatalogRepository implements CatalogRepository {
  constructor(private readonly db: Database) {}

  async insert(
    t: {
      id: string;
      professionalId: string;
      name: string;
      description: string;
      sessions: number;
      sessionDurationMin: number;
      totalPriceCents: number;
      validityDays: number;
      status: TemplateStatus;
    },
    now: Date,
  ): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO catalog.package_templates
         (id, professional_id, name, description, sessions, session_duration_min,
          total_price_cents, validity_days, status, version, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,1,$10,$10)
       ON CONFLICT (professional_id, lower(name)) DO NOTHING`,
      [
        t.id,
        t.professionalId,
        t.name,
        t.description,
        t.sessions,
        t.sessionDurationMin,
        t.totalPriceCents,
        t.validityDays,
        t.status,
        now,
      ],
    );
    return res.rowCount === 1;
  }

  async findById(id: string) {
    const { rows } = await this.db.query<Row>(
      `SELECT ${COLS} FROM catalog.package_templates WHERE id = $1`,
      [id],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async listByTenant(tenantId: string, opts: { activeOnly: boolean }) {
    const { rows } = await this.db.query<Row>(
      `SELECT ${COLS} FROM catalog.package_templates
        WHERE professional_id = $1 AND ($2 OR status = 'ACTIVE')
        ORDER BY created_at`,
      [tenantId, !opts.activeOnly],
    );
    return rows.map(toDomain);
  }

  async updateFields(
    id: string,
    expectedVersion: number,
    patch: {
      name?: string;
      description?: string;
      sessions?: number;
      sessionDurationMin?: number;
      totalPriceCents?: number;
      validityDays?: number;
    },
    now: Date,
  ) {
    const { rows } = await this.db.query<Row>(
      `UPDATE catalog.package_templates SET
          name                 = COALESCE($3, name),
          description          = COALESCE($4, description),
          sessions             = COALESCE($5, sessions),
          session_duration_min = COALESCE($6, session_duration_min),
          total_price_cents    = COALESCE($7, total_price_cents),
          validity_days        = COALESCE($8, validity_days),
          version              = version + 1,
          updated_at           = $2
        WHERE id = $1 AND version = $9
        RETURNING *`,
      [
        id,
        now,
        patch.name ?? null,
        patch.description ?? null,
        patch.sessions ?? null,
        patch.sessionDurationMin ?? null,
        patch.totalPriceCents ?? null,
        patch.validityDays ?? null,
        expectedVersion,
      ],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }

  async setStatus(
    id: string,
    expectedVersion: number,
    status: TemplateStatus,
    now: Date,
  ): Promise<PackageTemplate | null> {
    const { rows } = await this.db.query<Row>(
      `UPDATE catalog.package_templates SET status = $3, version = version + 1, updated_at = $4
        WHERE id = $1 AND version = $2
        RETURNING *`,
      [id, expectedVersion, status, now],
    );
    return rows[0] ? toDomain(rows[0]) : null;
  }
}
