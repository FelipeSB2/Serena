import type { AuditEntry, AuditRecordInput } from '../domain/entry';

/**
 * Porta injetável nos casos de uso administrativos (o "@Audited" do plano
 * §7 M12). Grava na transação CORRENTE do chamador via ALS.
 */
export interface AuditRecorder {
  record(input: AuditRecordInput): Promise<void>;
}

/** Porta do repositório do audit — deliberadamente SEM update/delete. */
export interface AuditRepository {
  /** Serializa o apêndice (advisory lock transacional — liberado no fim da tx). */
  advisoryLock(): Promise<void>;
  /** Última linha por `id` (uuidv7 = ordem de inserção) para o `prev_hash`. */
  lastRow(): Promise<{ id: string; rowHash: string } | null>;
  append(entry: AuditEntry): Promise<void>;
  /** Todas as linhas em ordem de `id` (verificação da cadeia). */
  listAll(): Promise<AuditEntry[]>;
  /** Página da trilha por tenant, mais recente primeiro. */
  list(filter: AuditListFilter): Promise<AuditListResult>;
}

export interface AuditListFilter {
  professionalId: string;
  limit: number;
  /** Cursor: devolve linhas com `occurred_at` estritamente anterior (ISO). */
  before?: Date;
  from?: Date;
  to?: Date;
  entityId?: string;
  action?: string;
}

export interface AuditListResult {
  entries: AuditEntry[];
  /** Cursor da próxima página (occurred_at da última linha) — null no fim. */
  nextBefore: string | null;
}
