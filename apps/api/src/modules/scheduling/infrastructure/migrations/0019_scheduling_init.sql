-- scheduling (M09, F3.3): agendamentos com reserva atômica de crédito.
-- A garantia estrutural central é a EXCLUSION CONSTRAINT: dois agendamentos
-- SCHEDULED do MESMO profissional nunca se sobrepõem em `blocked_range`
-- (sessão + gap) — o banco devolve 23P01 e a transação inteira (inclusive a
-- reserva de crédito) sofre rollback (§9.2 passo 3).
-- D-01: a duração vem do pacote (snapshot da compra) — o agendamento grava
-- `session_duration_min` para rastreabilidade e o `blocked_range` já embute o
-- gap entre sessões (inter_session_gap_min da profissional).
-- Plano: docs/plans/2026-12-11-fase3-agendamento.md (§1 F3.3, §2, §3)
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE SCHEMA IF NOT EXISTS scheduling;

CREATE TABLE scheduling.appointments (
  id                   uuid PRIMARY KEY,
  professional_id      uuid        NOT NULL REFERENCES professionals.professionals(id),
  patient_id           uuid        NOT NULL,
  credit_lot_id        uuid        NOT NULL REFERENCES credits.credit_lots(id),
  starts_at            timestamptz NOT NULL,
  ends_at              timestamptz NOT NULL,
  -- Sessão + gap: [starts_at, ends_at + gap_min). A consistência com as
  -- colunas é CHECK da tabela — o gap é gravado junto (rastreável).
  blocked_range        tstzrange   NOT NULL,
  gap_min              smallint    NOT NULL CHECK (gap_min >= 0),
  session_duration_min smallint    NOT NULL CHECK (session_duration_min BETWEEN 15 AND 480),
  status               text        NOT NULL CHECK (status IN
                         ('SCHEDULED','AWAITING_RESCHEDULE','COMPLETED','NO_SHOW','CANCELLED')),
  origin               text        NOT NULL CHECK (origin IN ('PATIENT','ADMIN')),
  rescheduled_from     uuid        NULL REFERENCES scheduling.appointments(id),
  created_by           text        NOT NULL, -- 'patient:<uuid>' | 'professional:<uuid>'
  updated_by           text        NOT NULL,
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL,
  CONSTRAINT appointment_window CHECK (ends_at > starts_at),
  CONSTRAINT appointment_session_consistent CHECK (
    ends_at = starts_at + session_duration_min * interval '1 min'
  ),
  CONSTRAINT appointment_blocked_consistent CHECK (
    blocked_range = tstzrange(starts_at, ends_at + gap_min * interval '1 min', '[)')
  )
);

-- A invariante de não-sobreposição (§8.2): parcial — só agendamentos
-- SCHEDULED bloqueiam o horário (cancelados/concluídos/falta liberam).
-- btree_gist permite misturar = (uuid) com && (tstzrange) no EXCLUDE.
ALTER TABLE scheduling.appointments
  ADD CONSTRAINT appointments_no_overlap
  EXCLUDE USING gist (professional_id WITH =, blocked_range WITH &&)
  WHERE (status = 'SCHEDULED');

CREATE INDEX appointments_agenda ON scheduling.appointments (professional_id, starts_at);
CREATE INDEX appointments_by_patient ON scheduling.appointments (professional_id, patient_id, starts_at DESC);
-- Grade do dia (ScheduledIntervals): varredura por intervalo por profissional.
CREATE INDEX appointments_blocked_range ON scheduling.appointments
  USING gist (professional_id, blocked_range);

-- Histórico append-only: TODA transição de estado vira linha (transição, ator,
-- motivo, versão da política e desfecho do crédito — rastreabilidade em
-- disputas, §9.5). Nunca editado nem apagado (mesma disciplina do ledger).
CREATE TABLE scheduling.appointment_history (
  id              uuid PRIMARY KEY,
  appointment_id  uuid        NOT NULL REFERENCES scheduling.appointments(id),
  transition      text        NOT NULL CHECK (transition IN
                    ('BOOKED','RESCHEDULED','CANCELLED','COMPLETED','NO_SHOW','AWAITING_RESCHEDULE','CORRECTED')),
  from_status     text        NULL,
  to_status       text        NOT NULL,
  actor           text        NOT NULL,
  reason          text        NULL,
  policy_version  integer     NULL,
  credit_outcome  text        NULL CHECK (credit_outcome IS NULL OR credit_outcome IN ('RETURN','CONSUME')),
  starts_at       timestamptz NOT NULL, -- horário vigente na transição (novo, em remarcação)
  occurred_at     timestamptz NOT NULL,
  created_at      timestamptz NOT NULL
);

CREATE INDEX appointment_history_by_apt ON scheduling.appointment_history (appointment_id, occurred_at, id);
