-- notifications (M11): fila transacional de mensagens, com deduplicação e retentativas.
CREATE SCHEMA IF NOT EXISTS notifications;

CREATE TABLE notifications.notifications (
  id              uuid PRIMARY KEY,
  channel         text        NOT NULL CHECK (channel IN ('EMAIL')),
  recipient       text        NOT NULL,   -- Fase 0: e-mail direto; Fase 1+: resolvido via RecipientDirectory (identity)
  template_key    text        NOT NULL,
  payload         jsonb       NOT NULL,   -- somente dados NÃO clínicos (spec §12)
  dedupe_key      text        NOT NULL,
  send_at         timestamptz NOT NULL,
  status          text        NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENDING','SENT','DEAD')),
  attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL,
  last_error      text,
  sent_at         timestamptz,
  created_at      timestamptz NOT NULL,
  CONSTRAINT uq_notifications_dedupe UNIQUE (dedupe_key)
);
CREATE INDEX notifications_due_idx ON notifications.notifications (next_attempt_at, id)
  WHERE status IN ('PENDING','SENDING');
CREATE INDEX notifications_dead_idx ON notifications.notifications (created_at) WHERE status = 'DEAD';
