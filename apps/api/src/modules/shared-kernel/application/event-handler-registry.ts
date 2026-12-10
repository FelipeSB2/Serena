import type { DomainEvent } from '../domain/domain-event';

export type EventHandlerFn = (event: DomainEvent) => Promise<void>;

export interface RegisteredHandler {
  /** Nome único e estável do consumidor (chave de idempotência junto com o id do evento). */
  readonly name: string;
  readonly handle: EventHandlerFn;
}

/**
 * Registro em processo de consumidores de eventos. O dispatcher do outbox entrega cada evento
 * a cada consumidor no máximo uma vez efetiva (idempotência via `processed_events`).
 * Handlers rodam DENTRO da transação do dispatcher: só devem fazer trabalho de banco.
 * Efeitos externos (e-mail) viram linhas em tabelas próprias e saem por jobs.
 */
export class EventHandlerRegistry {
  private readonly byType = new Map<string, RegisteredHandler[]>();

  register(eventType: string, name: string, handle: EventHandlerFn): void {
    const list = this.byType.get(eventType) ?? [];
    if (list.some((h) => h.name === name)) {
      throw new Error(`Handler duplicado: ${name} para ${eventType}`);
    }
    list.push({ name, handle });
    this.byType.set(eventType, list);
  }

  handlersFor(eventType: string): readonly RegisteredHandler[] {
    return this.byType.get(eventType) ?? [];
  }
}
