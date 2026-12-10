import type { Database } from '../../shared-kernel/public-api';
import type { Notification, NotificationStatus } from '../domain/notification';
import type { NewNotification, NotificationRepository } from '../application/ports';

interface Row {
  id: string;
  channel: 'EMAIL';
  recipient: string;
  template_key: string;
  payload: Record<string, unknown>;
  dedupe_key: string;
  send_at: Date;
  status: NotificationStatus;
  attempts: number;
  next_attempt_at: Date;
}

export class PgNotificationRepository implements NotificationRepository {
  constructor(private readonly db: Database) {}

  async enqueue(n: NewNotification): Promise<boolean> {
    const res = await this.db.query(
      `INSERT INTO notifications.notifications
         (id, channel, recipient, template_key, payload, dedupe_key, send_at, status, attempts, next_attempt_at, created_at)
       VALUES ($1, 'EMAIL', $2, $3, $4::jsonb, $5, $6, 'PENDING', 0, $6, $7)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [n.id, n.recipient, n.templateKey, JSON.stringify(n.payload), n.dedupeKey, n.sendAt, n.now],
    );
    return res.rowCount === 1;
  }

  async claimDue(now: Date, limit: number, visibilityMs: number): Promise<Notification[]> {
    const { rows } = await this.db.query<Row>(
      `UPDATE notifications.notifications n
          SET status = 'SENDING', next_attempt_at = $3
        WHERE n.id IN (
          SELECT id FROM notifications.notifications
           WHERE status IN ('PENDING','SENDING') AND next_attempt_at <= $1 AND send_at <= $1
           ORDER BY send_at, id
           LIMIT $2
             FOR UPDATE SKIP LOCKED)
        RETURNING n.id, n.channel, n.recipient, n.template_key, n.payload, n.dedupe_key,
                  n.send_at, n.status, n.attempts, n.next_attempt_at`,
      [now, limit, new Date(now.getTime() + visibilityMs)],
    );
    return rows
      .map((r) => ({
        id: r.id,
        channel: r.channel,
        recipient: r.recipient,
        templateKey: r.template_key,
        payload: r.payload,
        dedupeKey: r.dedupe_key,
        sendAt: r.send_at,
        status: r.status,
        attempts: r.attempts,
        nextAttemptAt: r.next_attempt_at,
      }))
      .sort((a, b) => a.sendAt.getTime() - b.sendAt.getTime() || a.id.localeCompare(b.id));
  }

  async markSent(id: string, now: Date): Promise<void> {
    await this.db.query(
      `UPDATE notifications.notifications SET status = 'SENT', sent_at = $2, last_error = NULL WHERE id = $1`,
      [id, now],
    );
  }

  async markFailure(
    id: string,
    p: { attempts: number; dead: boolean; nextAttemptAt: Date; error: string },
  ): Promise<void> {
    await this.db.query(
      `UPDATE notifications.notifications
          SET attempts = $2, status = $3, next_attempt_at = $4, last_error = $5
        WHERE id = $1`,
      [id, p.attempts, p.dead ? 'DEAD' : 'PENDING', p.nextAttemptAt, p.error],
    );
  }
}
