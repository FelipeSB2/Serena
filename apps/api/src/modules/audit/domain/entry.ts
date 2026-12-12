import { createHash } from 'node:crypto';

/**
 * audit (M12, F4.1) — domínio PURO (sem repositório, sem framework): tipos da
 * trilha, redação de PII, JSON canônico e o hash encadeado da linha. Precedente
 * de `node:crypto` no domínio: TOTP (F1.3, ADR-0005 §11).
 */

/** Ator da ação registrada. `system` = transição automática (job/evento). */
export type AuditActorInput =
  | { kind: 'professional' | 'patient'; id: string; role: string }
  | { kind: 'system'; role?: string };

/** Entrada de `AuditRecorder.record` — antes da redação e do hash. */
export interface AuditRecordInput {
  professionalId: string;
  actor: AuditActorInput;
  /** Código estável `<modulo>.<entidade>.<verbo>` (ex.: `payments.payment.confirmed`). */
  action: string;
  entityType: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
  reason?: string | null;
  occurredAt?: Date;
  /** Onde nasceu o registro: caso de uso instrumentado ou consumidor de job. */
  source?: 'use-case' | 'job';
}

/** Linha gravada (o que efetivamente vai ao banco — já redigida). */
export interface AuditEntry {
  id: string;
  occurredAt: Date;
  professionalId: string;
  actorKind: 'professional' | 'patient' | 'system';
  actorId: string | null;
  role: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  requestId: string | null;
  source: 'use-case' | 'job';
  prevHash: string;
  rowHash: string;
}

const EMAIL_KEY = /e-?mail$/i;
const SENSITIVE_KEY = /(cpf|token|secret|password|passphrase)/i;

function maskEmail(value: string): string {
  const at = value.lastIndexOf('@');
  if (at <= 0) return '[REDACTED]';
  const domain = value.slice(at + 1);
  return `${value[0]!}***@${domain}`;
}

/**
 * Redação recursiva (spec §12): e-mails mascarados, identificadores sensíveis
 * (CPF, token, senha) removidos. Motivos e valores comerciais permanecem —
 * são justificativa de negócio, não PII.
 */
export function redactForAudit(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return value;
  }
  if (Array.isArray(value)) return value.map(redactForAudit);
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEY.test(k)) {
        out[k] = '[REDACTED]';
      } else if (EMAIL_KEY.test(k) && typeof v === 'string') {
        out[k] = maskEmail(v);
      } else {
        out[k] = redactForAudit(v);
      }
    }
    return out;
  }
  return null;
}

/** JSON canônico determinístico: chaves ordenadas, sem espaços. */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  return 'null';
}

/**
 * Hash da linha sobre o CONTEÚDO REDIGIDO gravado (a verificação recalcula
 * exatamente o que está no banco): sha256(prev_hash ‖ occurred_at ‖ ator ‖
 * ação ‖ entidade ‖ before ‖ after ‖ reason ‖ request_id).
 */
export function computeRowHash(row: {
  prevHash: string;
  occurredAt: Date;
  actorKind: string;
  actorId: string | null;
  role: string;
  action: string;
  entityType: string;
  entityId: string;
  before: unknown;
  after: unknown;
  reason: string | null;
  requestId: string | null;
}): string {
  const canonical = canonicalJson({
    prevHash: row.prevHash,
    occurredAt: row.occurredAt.toISOString(),
    actorKind: row.actorKind,
    actorId: row.actorId,
    role: row.role,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before,
    after: row.after,
    reason: row.reason,
    requestId: row.requestId,
  });
  return createHash('sha256').update(canonical).digest('hex');
}
