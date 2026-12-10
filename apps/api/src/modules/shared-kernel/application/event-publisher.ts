import type { DomainEvent } from '../domain/domain-event';
import type { Clock } from '../domain/clock';
import type { IdGenerator } from '../domain/id';

/**
 * Publica eventos NA TRANSAÇÃO CORRENTE (Outbox): o evento só existe se a transação confirmar.
 * Lança erro se chamado fora de uma transação — evita "salvou mas não avisou".
 */
export interface EventPublisher {
  publish(events: readonly DomainEvent[]): Promise<void>;
}

export class EventFactory {
  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  create<T>(type: string, payload: T, options: { tenantId?: string | null } = {}): DomainEvent<T> {
    return {
      id: this.ids.next(),
      type,
      occurredAt: this.clock.now(),
      tenantId: options.tenantId ?? null,
      payload,
    };
  }
}
