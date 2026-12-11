-- availability (M08, F3.1): quando a profissional atende e como a grade de
-- horários é gerada. NÃO conhece agendamentos — os intervalos ocupados chegam
-- POR PARÂMETRO ao gerador puro (evita dependência cíclica com scheduling).
-- D-01: a duração vem do pacote (snapshot); a disponibilidade define apenas a
-- grade (passo) e o intervalo entre sessões — o gerador garante que
-- duração + intervalo cabem na janela.
-- Plano: docs/plans/2026-12-11-fase3-agendamento.md (§1 F3.1)
CREATE SCHEMA IF NOT EXISTS availability;

-- Regras semanais em MINUTOS LOCAIS (fuso IANA da profissional, D-14): várias
-- linhas no mesmo dia modelam janelas (ex.: 08–12 e 14–18 = almoço).
-- A sobreposição é validada no caso de uso (PUT atômico do conjunto inteiro).
CREATE TABLE availability.weekly_rules (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id) ON DELETE CASCADE,
  weekday         smallint    NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0=domingo (getDay)
  start_minute    smallint    NOT NULL CHECK (start_minute >= 0 AND start_minute < 1440),
  end_minute      smallint    NOT NULL CHECK (end_minute > 0 AND end_minute <= 1440),
  created_at      timestamptz NOT NULL,
  CONSTRAINT weekly_rule_window CHECK (end_minute > start_minute)
);

CREATE INDEX weekly_rules_by_pro ON availability.weekly_rules (professional_id, weekday);

-- Férias/ausências por DIA (data local da profissional), inclusive ambos os lados.
CREATE TABLE availability.time_off (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id) ON DELETE CASCADE,
  starts_on       date        NOT NULL,
  ends_on         date        NOT NULL,
  reason          text        NOT NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT time_off_range CHECK (ends_on >= starts_on)
);

CREATE INDEX time_off_by_pro ON availability.time_off (professional_id, starts_on);

-- Indisponibilidade pontual com horário exato (UTC) — diferente do time_off
-- por dia. D-07: criar bloqueio sobre agendamentos existentes NÃO os cancela;
-- a API devolve a lista de conflitos e a psicóloga resolve (cancelar pela
-- profissional ⇒ AWAITING_RESCHEDULE com crédito devolvido — fluxo §9.4).
CREATE TABLE availability.blocks (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id) ON DELETE CASCADE,
  starts_at       timestamptz NOT NULL,
  ends_at         timestamptz NOT NULL,
  reason          text        NOT NULL,
  created_at      timestamptz NOT NULL,
  CONSTRAINT block_range CHECK (ends_at > starts_at)
);

CREATE INDEX blocks_by_pro_range ON availability.blocks (professional_id, starts_at);

-- Ajustes da grade por profissional (1 linha; ausente = defaults do domínio).
CREATE TABLE availability.settings (
  professional_id       uuid PRIMARY KEY REFERENCES professionals.professionals(id) ON DELETE CASCADE,
  slot_step_min         smallint    NOT NULL DEFAULT 30,
  inter_session_gap_min smallint    NOT NULL DEFAULT 15,
  min_lead_hours        smallint    NOT NULL DEFAULT 24,
  max_lead_days         smallint    NOT NULL DEFAULT 60,
  updated_at            timestamptz NOT NULL,
  CONSTRAINT settings_sane CHECK (
    slot_step_min BETWEEN 5 AND 120
    AND inter_session_gap_min BETWEEN 0 AND 120
    AND min_lead_hours BETWEEN 0 AND 720
    AND max_lead_days BETWEEN 1 AND 365
  )
);
