import type { Database } from '../../shared-kernel/public-api';
import type { AuditEntry } from '../domain/entry';
import type { AuditListFilter, AuditListResult, AuditRepository } from '../application/ports';

/**
 * audit (M12, F4.1) — repositório PG SOMENTE-ESCRITA-APÊNDICE: nenhum método
 * de update/delete existe (o gatilho do banco barra mesmo que alguém tente
 * por fora). Consultas participam da transação corrente via ALS.
 */
interface AuditRow {
  id: string;
  occurred_at: Date;
  professional_id: string;
  actor_kind: string;
  actor_id: string | null;
  role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  request_id: string | null;
  source: string;
  prev_hash: string;
  row_hash: string;
}

function toEntry(r: AuditRow): AuditEntry {
  return {
    id: r.id,
    occurredAt: new Date(r.occurred_at),
    professionalId: r.professional_id,
    actorKind: r.actor_kind as AuditEntry['actorKind'],
    actorId: r.actor_id,
    role: r.role,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    before: r.before ?? null,
    after: r.after ?? null,
    reason: r.reason,
    requestId: r.request_id,
    source: r.source as AuditEntry['source'],
    prevHash: r.prev_hash,
    rowHash: r.row_hash,
  };
}

export class PgAuditRepository implements AuditRepository {
  constructor(private readonly db: Database) {}

  advisoryLock(): Promise<void> {
    // Serializa o cálculo do prev_hash: duas gravações simultâneas nunca
    // alegam o mesmo "último". Xact-lock: liberado no COMMIT/ROLLBACK da tx
    // corrente (todos os chamadores gravam dentro de uma transação).
    return this.db.query('SELECT pg_advisory_xact_lock(2020020)').then(() => undefined);
  }

  async lastRow(): Promise<{ id: string; rowHash: string } | null> {
    const { rows } = await this.db.query<AuditRow>(
      `SELECT id, row_hash FROM audit.audit_log ORDER BY id DESC LIMIT 1`,
    );
    const r = rows[0];
    return r ? { id: r.id, rowHash: r.row_hash } : null;
  }

  append(entry: AuditEntry): Promise<void> {
    return this.db
      .query(
        `INSERT INTO audit.audit_log
           (id, occurred_at, professional_id, actor_kind, actor_id, role, action,
            entity_type, entity_id, "before", "after", reason, request_id, source,
            prev_hash, row_hash, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
        [
          entry.id,
          entry.occurredAt,
          entry.professionalId,
          entry.actorKind,
          entry.actorId,
          entry.role,
          entry.action,
          entry.entityType,
          entry.entityId,
          JSON.stringify(entry.before ?? null),
          JSON.stringify(entry.after ?? null),
          entry.reason,
          entry.requestId,
          entry.source,
          entry.prevHash,
          entry.rowHash,
          entry.occurredAt,
        ],
      )
      .then(() => undefined);
  }

  async listAll(): Promise<AuditEntry[]> {
    const { rows } = await this.db.query<AuditRow>(`SELECT * FROM audit.audit_log ORDER BY id ASC`);
    return rows.map(toEntry);
  }

  async list(filter: AuditListFilter): Promise<AuditListResult> {
    const where: string[] = ['professional_id = $1'];
    const params: unknown[] = [filter.professionalId];
    let p = 2;
    if (filter.before) {
      where.push(`occurred_at < $${p++}`);
      params.push(filter.before);
    }
    if (filter.from) {
      where.push(`occurred_at >= $${p++}`);
      params.push(filter.from);
    }
    if (filter.to) {
      where.push(`occurred_at <= $${p++}`);
      params.push(filter.to);
    }
    if (filter.entityId) {
      where.push(`entity_id = $${p++}`);
      params.push(filter.entityId);
    }
    if (filter.action) {
      where.push(`action = $${p++}`);
      params.push(filter.action);
    }
    params.push(filter.limit + 1); // +1: detecta se há próxima página
    const { rows } = await this.db.query<AuditRow>(
      `SELECT * FROM audit.audit_log WHERE ${where.join(' AND ')}
         ORDER BY occurred_at DESC, id DESC LIMIT $${p}`,
      params,
    );
    const page = rows.slice(0, filter.limit).map(toEntry);
    const hasNext = rows.length > filter.limit;
    const last = page.at(-1);
    return {
      entries: page,
      nextBefore: hasNext && last ? last.occurredAt.toISOString() : null,
    };
  }
}
