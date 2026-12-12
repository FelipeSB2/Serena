import type { Database } from '../../shared-kernel/public-api';
import type { Notification, NotificationStatus } from '../domain/notification';
import type {
  NewNotification,
  NotificationPreferences,
  NotificationRepository,
} from '../application/ports';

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

  // --- F5.1 (M11 timers, D-12) ---

  async cancelPendingByDedupePrefix(prefix: string): Promise<number> {
    const res = await this.db.query(
      `UPDATE notifications.notifications
          SET status = 'CANCELLED'
        WHERE status = 'PENDING' AND dedupe_key LIKE $1 || '%'`,
      [prefix],
    );
    return res.rowCount ?? 0;
  }

  async getPreferences(patientId: string): Promise<NotificationPreferences | null> {
    const { rows } = await this.db.query<{
      patient_id: string;
      reminders_enabled: boolean;
      updated_at: Date;
      updated_by: string;
    }>(
      `SELECT patient_id, reminders_enabled, updated_at, updated_by
         FROM notifications.preferences WHERE patient_id = $1`,
      [patientId],
    );
    const r = rows[0];
    if (!r) return null;
    return {
      patientId: r.patient_id,
      remindersEnabled: r.reminders_enabled,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
    };
  }

  async upsertPreferences(p: {
    patientId: string;
    remindersEnabled: boolean;
    updatedAt: Date;
    updatedBy: string;
  }): Promise<NotificationPreferences> {
    const { rows } = await this.db.query<{
      patient_id: string;
      reminders_enabled: boolean;
      updated_at: Date;
      updated_by: string;
    }>(
      `INSERT INTO notifications.preferences (patient_id, reminders_enabled, updated_at, updated_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (patient_id)
         DO UPDATE SET reminders_enabled = EXCLUDED.reminders_enabled,
                       updated_at = EXCLUDED.updated_at,
                       updated_by = EXCLUDED.updated_by
       RETURNING patient_id, reminders_enabled, updated_at, updated_by`,
      [p.patientId, p.remindersEnabled, p.updatedAt, p.updatedBy],
    );
    const r = rows[0]!;
    return {
      patientId: r.patient_id,
      remindersEnabled: r.reminders_enabled,
      updatedAt: r.updated_at,
      updatedBy: r.updated_by,
    };
  }
}
