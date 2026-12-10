import type { Clock, IdGenerator } from '../../shared-kernel/public-api';
import type { NotificationRepository } from './ports';

export interface EnqueueNotificationInput {
  recipient: string;
  templateKey: string;
  payload?: Record<string, unknown>;
  /** Chave única da notificação lógica: reprocessar o mesmo evento nunca duplica o e-mail. */
  dedupeKey: string;
  sendAt?: Date;
}

/** Chamado pelos consumidores de eventos, DENTRO da transação do dispatcher (só toca o banco). */
export class EnqueueNotification {
  constructor(
    private readonly repo: NotificationRepository,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  async execute(input: EnqueueNotificationInput): Promise<{ created: boolean }> {
    const now = this.clock.now();
    const created = await this.repo.enqueue({
      id: this.ids.next(),
      recipient: input.recipient,
      templateKey: input.templateKey,
      payload: input.payload ?? {},
      dedupeKey: input.dedupeKey,
      sendAt: input.sendAt ?? now,
      now,
    });
    return { created };
  }
}
