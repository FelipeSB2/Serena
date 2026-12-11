-- cancellation_policy (M10, F3.2): política VERSIONADA por profissional —
-- decide o que acontece com o crédito em cancelamento/falta/remarcação.
-- Módulo de POLÍTICA PURA: o scheduling executa a decisão (evaluate).
-- Invariantes (spec §8): janela contada a partir do INÍCIO da sessão em UTC;
-- exatamente 24 h conta como "dentro do prazo"; cancelamento pela
-- profissional NUNCA penaliza (admin_cancel_outcome só aceita RETURN — o
-- caso de uso também valida; o banco reforça).
-- A versão aplicada é gravada em CADA decisão (appointment_history) —
-- rastreabilidade em disputas.
-- Plano: docs/plans/2026-12-11-fase3-agendamento.md (§1 F3.2)
CREATE SCHEMA IF NOT EXISTS cancellation_policy;

CREATE TABLE cancellation_policy.policies (
  professional_id           uuid PRIMARY KEY REFERENCES professionals.professionals(id) ON DELETE CASCADE,
  version                   integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  window_hours              smallint    NOT NULL DEFAULT 24 CHECK (window_hours BETWEEN 1 AND 168),
  late_cancel_outcome       text        NOT NULL DEFAULT 'CONSUME' CHECK (late_cancel_outcome IN ('RETURN','CONSUME')),
  no_show_outcome           text        NOT NULL DEFAULT 'CONSUME' CHECK (no_show_outcome IN ('RETURN','CONSUME')),
  admin_cancel_outcome      text        NOT NULL DEFAULT 'RETURN' CHECK (admin_cancel_outcome = 'RETURN'),
  reschedule_window_hours   smallint    NOT NULL DEFAULT 24 CHECK (reschedule_window_hours BETWEEN 0 AND 168),
  updated_at                timestamptz NOT NULL
);
