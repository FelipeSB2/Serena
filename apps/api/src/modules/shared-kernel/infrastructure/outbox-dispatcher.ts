import type { Database } from '../application/database';
import type { EventHandlerRegistry } from '../application/event-handler-registry';
import type { Logger } from '../application/logger';
import type { TransactionManager } from '../application/transaction-manager';
import { backoffDelayMs } from '../application/backoff';
import type { Clock } from '../domain/clock';
import type { DomainEvent } from '../domain/domain-event';

interface OutboxRow {
  id: string;
  type: string;
  tenant_id: string | null;
  payload: unknown;
  occurred_at: Date;
  attempts: number;
}

export interface OutboxDispatcherOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
}

/**
 * Entrega eventos do outbox aos consumidores registrados.
 *  - Cada evento é processado em SUA transação: `FOR UPDATE SKIP LOCKED` permite vários workers.
 *  - Consumidores são idempotentes (`processed_events`) e rodam na mesma transação que marca o
 *    evento como publicado: ou tudo acontece, ou nada (at-least-once + efeito único).
 *  - Falha ⇒ rollback do evento, `attempts+1` e backoff; esgotadas as tentativas ⇒ `DEAD` + alerta no log.
 */
export class OutboxDispatcher {
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;

  constructor(
    private readonly db: Database,
    private readonly txm: TransactionManager,
    private readonly registry: EventHandlerRegistry,
    private readonly clock: Clock,
    private readonly logger: Logger,
    options: OutboxDispatcherOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 10;
    this.baseDelayMs = options.baseDelayMs ?? 1_000;
  }

  /** Processa até `limit` eventos devidos. Retorna quantos foram tratados (com sucesso ou falha). */
  async dispatchBatch(limit = 50): Promise<number> {
    let handled = 0;
    while (handled < limit && (await this.dispatchNext())) handled += 1;
    return handled;
  }

  private async dispatchNext(): Promise<boolean> {
    let claimed: OutboxRow | undefined;
    try {
      return await this.txm.run(async () => {
        const { rows } = await this.db.query<OutboxRow>(
          `SELECT id, type, tenant_id, payload, occurred_at, attempts
             FROM platform.outbox
            WHERE status = 'PENDING' AND next_attempt_at <= $1
            ORDER BY id
            LIMIT 1
              FOR UPDATE SKIP LOCKED`,
          [this.clock.now()],
        );
        claimed = rows[0];
        if (!claimed) return false;

        const event: DomainEvent = {
          id: claimed.id,
          type: claimed.type,
          occurredAt: claimed.occurred_at,
          tenantId: claimed.tenant_id,
          payload: claimed.payload,
        };

        for (const handler of this.registry.handlersFor(event.type)) {
          const first = await this.db.query(
            `INSERT INTO platform.processed_events (event_id, handler, processed_at)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [event.id, handler.name, this.clock.now()],
          );
          if (first.rowCount === 0) continue; // já processado por este consumidor
          await handler.handle(event);
        }

        await this.db.query(
          `UPDATE platform.outbox SET status = 'PUBLISHED', published_at = $2 WHERE id = $1`,
          [event.id, this.clock.now()],
        );
        return true;
      });
    } catch (error) {
      if (!claimed) throw error; // falha antes de reivindicar um evento (ex.: banco fora)
      await this.registerFailure(claimed, error);
      return true;
    }
  }

  private async registerFailure(row: OutboxRow, error: unknown): Promise<void> {
    const attempts = row.attempts + 1;
    const dead = attempts >= this.maxAttempts;
    const nextAttempt = new Date(
      this.clock.now().getTime() + backoffDelayMs(attempts, this.baseDelayMs),
    );
    const message = error instanceof Error ? error.message : String(error);

    await this.db.query(
      `UPDATE platform.outbox
          SET attempts = $2, status = $3, next_attempt_at = $4, last_error = $5
        WHERE id = $1`,
      [row.id, attempts, dead ? 'DEAD' : 'PENDING', nextAttempt, message.slice(0, 1000)],
    );
    // Sem payload/PII no log.
    const fields = { eventId: row.id, type: row.type, attempts, error: message.slice(0, 200) };
    if (dead) this.logger.error('outbox.event_dead', fields);
    else this.logger.warn('outbox.event_failed', fields);
  }
}
