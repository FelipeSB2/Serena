-- notifications (M11, F5.1): preferências do paciente (D-12) e estado CANCELLED
-- para lembretes cancelados por cancelamento/remarcação da sessão.

-- D-12: o paciente pode desativar LEMBRETES, nunca as notificações transacionais.
-- Sem linha = default TRUE (pacientes existentes não precisam de backfill).
CREATE TABLE IF NOT EXISTS notifications.preferences (
  patient_id        uuid PRIMARY KEY,
  reminders_enabled boolean     NOT NULL DEFAULT TRUE,
  updated_at        timestamptz NOT NULL,
  updated_by        text        NOT NULL
);

-- Lembrete cancelado: `send_at` ainda não venceu mas a sessão saiu do mapa
-- (cancelada, falta com devolução ou remarcada). Expand do CHECK de status.
ALTER TABLE notifications.notifications DROP CONSTRAINT notifications_status_check;
ALTER TABLE notifications.notifications
  ADD CONSTRAINT notifications_status_check
  CHECK (status IN ('PENDING','SENDING','SENT','DEAD','CANCELLED'));
