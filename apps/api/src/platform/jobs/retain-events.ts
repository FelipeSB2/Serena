/**
 * platform (F6.4, P-05): job de retenção — apaga o que já cumpriu seu papel:
 * - `platform.outbox` PUBLISHED além da retenção (o payload não vaza tokens para sempre);
 * - `platform.processed_events` além da retenção (o evento dono já não existe);
 * - `notifications.notifications` SENT além da retenção (histórico de envio do titular).
 * PENDING/DEAD nunca são tocados (ainda em trânsito / para investigação).
 * Idempotente por construção: reexecutar só re-aplica os mesmos DELETE.
 */
import type { Database } from '../../modules/shared-kernel/public-api';
import type { Logger } from '../../modules/shared-kernel/public-api';
import type { AppConfig } from '../config/config';

export interface RetentionReport {
  outboxDeleted: number;
  processedEventsDeleted: number;
  notificationsDeleted: number;
}

export class RetainEvents {
  constructor(
    private readonly db: Database,
    private readonly config: Pick<
      AppConfig,
      'outboxRetentionDays' | 'processedEventsRetentionDays' | 'notificationsRetentionDays'
    >,
    private readonly logger?: Logger,
  ) {}

  async execute(): Promise<RetentionReport> {
    const outbox = await this.db.query(
      `DELETE FROM platform.outbox
        WHERE status = 'PUBLISHED' AND published_at < now() - ($1 || ' days')::interval`,
      [this.config.outboxRetentionDays],
    );
    const processed = await this.db.query(
      `DELETE FROM platform.processed_events
        WHERE processed_at < now() - ($1 || ' days')::interval`,
      [this.config.processedEventsRetentionDays],
    );
    const notifications = await this.db.query(
      `DELETE FROM notifications.notifications
        WHERE status = 'SENT' AND sent_at < now() - ($1 || ' days')::interval`,
      [this.config.notificationsRetentionDays],
    );
    const report: RetentionReport = {
      outboxDeleted: outbox.rowCount ?? 0,
      processedEventsDeleted: processed.rowCount ?? 0,
      notificationsDeleted: notifications.rowCount ?? 0,
    };
    this.logger?.info('platform.retain-events', { ...report });
    return report;
  }
}
