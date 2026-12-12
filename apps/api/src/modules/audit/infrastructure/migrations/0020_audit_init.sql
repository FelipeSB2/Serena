-- audit (M12, F4.1): trilha imutável de ações administrativas — "quem, o quê,
-- quando" com encadeamento por hash (tamper-evident). Append-only por trigger
-- (mesma disciplina do ledger 0013); UPDATE/DELETE são revogados no banco.
-- Plano: docs/plans/2026-12-12-fase4-auditoria-painel.md (§2, §3)
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE audit.audit_log (
  id              uuid PRIMARY KEY,
  occurred_at     timestamptz NOT NULL,
  professional_id uuid        NOT NULL,
  actor_kind      text        NOT NULL CHECK (actor_kind IN ('professional','patient','system')),
  actor_id        uuid        NULL,
  role            text        NOT NULL,
  action          text        NOT NULL,           -- '<modulo>.<entidade>.<verbo>' (código estável)
  entity_type     text        NOT NULL,
  entity_id       text        NOT NULL,
  "before"        jsonb       NULL,               -- redigido (e-mail mascarado; sem PII)
  "after"         jsonb       NULL,               -- redigido
  reason          text        NULL,
  request_id      text        NULL,               -- enriquecimento via ALS na Fase 6 (dívida)
  source          text        NOT NULL CHECK (source IN ('use-case','job')),
  prev_hash       text        NOT NULL,           -- '' na primeira linha
  row_hash        text        NOT NULL,
  created_at      timestamptz NOT NULL
);

CREATE INDEX audit_by_time ON audit.audit_log (professional_id, occurred_at DESC, id DESC);
CREATE INDEX audit_by_entity ON audit.audit_log (entity_type, entity_id, occurred_at DESC);

-- Append-only por trigger: UPDATE/DELETE são revogados no banco (não confiamos
-- só em disciplina de código — mesma garantia do ledger_entries, 0013).
CREATE OR REPLACE FUNCTION audit.audit_is_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit.audit_log é append-only (% bloqueado em %)', TG_OP, OLD.id;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_append_only
  BEFORE UPDATE OR DELETE ON audit.audit_log
  FOR EACH ROW EXECUTE FUNCTION audit.audit_is_append_only();
