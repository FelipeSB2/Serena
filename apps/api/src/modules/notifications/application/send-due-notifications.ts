import type { Clock, Logger, TransactionManager } from '../../shared-kernel/public-api';
import { backoffDelayMs } from '../../shared-kernel/public-api';
import { renderTemplate } from '../domain/notification';
import type { NotificationChannel, NotificationRepository } from './ports';

export interface SendDueOptions {
  maxAttempts?: number;
  baseDelayMs?: number;
  visibilityMs?: number;
  batchSize?: number;
}

/**
 * Job de envio. O envio externo ocorre FORA de qualquer transação de negócio (P9):
 *  1) transação curta reivindica o lote (SKIP LOCKED + visibility timeout);
 *  2) envia pelo canal, sem transação aberta;
 *  3) registra o resultado. Crash entre 2 e 3 ⇒ a notificação reaparece após o timeout
 *     (at-least-once; o provedor deduplica via `idempotencyKey`).
 */
export class SendDueNotifications {
  private readonly maxAttempts: number;
  private readonly baseDelayMs: number;
  private readonly visibilityMs: number;
  private readonly batchSize: number;

  constructor(
    private readonly repo: NotificationRepository,
    private readonly channel: NotificationChannel,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
    private readonly logger: Logger,
    options: SendDueOptions = {},
  ) {
    this.maxAttempts = options.maxAttempts ?? 5;
    this.baseDelayMs = options.baseDelayMs ?? 30_000;
    this.visibilityMs = options.visibilityMs ?? 5 * 60_000;
    this.batchSize = options.batchSize ?? 20;
  }

  async execute(): Promise<{ sent: number; failed: number }> {
    const claimed = await this.txm.run(() =>
      this.repo.claimDue(this.clock.now(), this.batchSize, this.visibilityMs),
    );
    let sent = 0;
    let failed = 0;

    for (const n of claimed) {
      try {
        const { subject, text } = renderTemplate(n.templateKey, n.payload);
        await this.channel.send({ to: n.recipient, subject, text, idempotencyKey: n.dedupeKey });
        await this.repo.markSent(n.id, this.clock.now());
        sent += 1;
      } catch (error) {
        failed += 1;
        const attempts = n.attempts + 1;
        const dead = attempts >= this.maxAttempts;
        const message = error instanceof Error ? error.message : String(error);
        await this.repo.markFailure(n.id, {
          attempts,
          dead,
          nextAttemptAt: new Date(
            this.clock.now().getTime() + backoffDelayMs(attempts, this.baseDelayMs),
          ),
          error: message.slice(0, 500),
        });
        // Sem destinatário nem conteúdo no log (PII).
        const fields = { notificationId: n.id, template: n.templateKey, attempts };
        if (dead) this.logger.error('notifications.dead', fields);
        else this.logger.warn('notifications.send_failed', fields);
      }
    }
    return { sent, failed };
  }
}
