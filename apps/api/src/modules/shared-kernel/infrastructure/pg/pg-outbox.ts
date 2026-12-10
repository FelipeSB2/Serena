import type { Database } from '../../application/database';
import type { EventPublisher } from '../../application/event-publisher';
import type { TransactionManager } from '../../application/transaction-manager';
import type { DomainEvent } from '../../domain/domain-event';
import type { Clock } from '../../domain/clock';

/** Grava eventos em `platform.outbox` na transação corrente (P9). */
export class PgOutbox implements EventPublisher {
  constructor(
    private readonly db: Database,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
  ) {}

  async publish(events: readonly DomainEvent[]): Promise<void> {
    if (events.length === 0) return;
    if (!this.txm.isActive()) {
      throw new Error('EventPublisher.publish exige transação ativa (Outbox transacional).');
    }
    const now = this.clock.now();
    for (const e of events) {
      await this.db.query(
        `INSERT INTO platform.outbox (id, type, tenant_id, payload, occurred_at, status, attempts, next_attempt_at, created_at)
         VALUES ($1, $2, $3, $4::jsonb, $5, 'PENDING', 0, $6, $6)`,
        [e.id, e.type, e.tenantId, JSON.stringify(e.payload), e.occurredAt, now],
      );
    }
  }
}
