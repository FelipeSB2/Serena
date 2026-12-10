-- credits (M07, F2.2): créditos em LOTES com validade própria (D-03) e ledger
-- append-only. As guardas de conservação nascem AQUI, antes de reserve/consume
-- (Fase 3): available+reserved+consumed+expired = total e contadores >= 0 são
-- CHECK da tabela — enforcement atômico com a escrita da linha (equivalente ao
-- "trigger de conservação" do plano, sem janela de inconsistência).
-- Concorrência: mutações de contadores SEMPRE por UPDATE condicional
-- (ex.: SET available = available - 1 WHERE id = $1 AND available > 0).
-- Plano: docs/plans/2026-12-10-fase2-payments.md (§3 credits)
CREATE SCHEMA IF NOT EXISTS credits;

CREATE TABLE credits.credit_lots (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id),
  patient_id      uuid        NOT NULL,
  purchase_id     uuid        NULL, -- lote de compra (F2.3); NULL para bônus/ajuste/carência
  origin          text        NOT NULL CHECK (origin IN ('PURCHASE','GRACE_RETURN','BONUS','ADJUSTMENT')),
  total           integer     NOT NULL CHECK (total > 0),
  available       integer     NOT NULL CHECK (available >= 0),
  reserved        integer     NOT NULL CHECK (reserved >= 0),
  consumed        integer     NOT NULL CHECK (consumed >= 0),
  expired         integer     NOT NULL CHECK (expired >= 0),
  expires_at      timestamptz NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL,
  -- Conservação (D-03/D-04): o que saiu de available foi para um dos destinos.
  CONSTRAINT lot_conservation CHECK (available + reserved + consumed + expired = total)
);

CREATE INDEX credit_lots_by_patient ON credits.credit_lots (professional_id, patient_id);
-- Varredura do job expireDue: só interessam lotes com saldo a vencer.
CREATE INDEX credit_lots_due ON credits.credit_lots (expires_at) WHERE available > 0;

-- Ledger append-only: a história financeira de créditos nunca é editada nem
-- apagada; correções entram como lançamentos novos (REVERSE/ADJUST).
CREATE TABLE credits.ledger_entries (
  id              uuid PRIMARY KEY,
  occurred_at     timestamptz NOT NULL,
  professional_id uuid        NOT NULL,
  patient_id      uuid        NOT NULL,
  lot_id          uuid        NOT NULL REFERENCES credits.credit_lots(id),
  operation       text        NOT NULL CHECK (operation IN ('GRANT','RESERVE','RELEASE','CONSUME','EXPIRE','GRACE_RETURN','ADJUST','REVERSE')),
  quantity        integer     NOT NULL CHECK (quantity > 0),
  reason          text        NOT NULL,
  actor           text        NOT NULL,          -- 'system:<job>' | 'professional:<uuid>' | 'purchase:<uuid>'
  appointment_id  uuid        NULL,              -- Fase 3 (agendamento consome por sessão)
  idempotency_key text        NULL,              -- ex.: grant:<purchase_id> (F2.3)
  created_at      timestamptz NOT NULL,
  CONSTRAINT ledger_key UNIQUE (idempotency_key)
);

CREATE INDEX ledger_by_patient ON credits.ledger_entries (professional_id, patient_id, occurred_at DESC);

-- Append-only por trigger: UPDATE/DELETE são revogados no banco (não confiamos
-- só em disciplina de código — auditoria).
CREATE OR REPLACE FUNCTION credits.ledger_is_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'credits.ledger_entries é append-only (% bloqueado em %)', TG_OP, OLD.id;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER ledger_append_only
  BEFORE UPDATE OR DELETE ON credits.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION credits.ledger_is_append_only();
