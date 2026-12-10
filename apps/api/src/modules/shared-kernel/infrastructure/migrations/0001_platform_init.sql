-- shared-kernel (schema `platform`): outbox, consumidores idempotentes e chaves de idempotência de API.
CREATE SCHEMA IF NOT EXISTS platform;

CREATE TABLE platform.outbox (
  id              uuid PRIMARY KEY,                       -- UUIDv7: ordenação temporal
  type            text        NOT NULL,                   -- ex.: PaymentConfirmed.v1
  tenant_id       uuid,
  payload         jsonb       NOT NULL,
  occurred_at     timestamptz NOT NULL,
  status          text        NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PUBLISHED','DEAD')),
  attempts        integer     NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_attempt_at timestamptz NOT NULL,
  last_error      text,
  published_at    timestamptz,
  created_at      timestamptz NOT NULL
);
CREATE INDEX outbox_due_idx ON platform.outbox (next_attempt_at, id) WHERE status = 'PENDING';
CREATE INDEX outbox_dead_idx ON platform.outbox (created_at) WHERE status = 'DEAD';

-- Cada consumidor processa cada evento uma única vez (idempotência at-least-once → efeito único).
CREATE TABLE platform.processed_events (
  event_id     uuid        NOT NULL,
  handler      text        NOT NULL,
  processed_at timestamptz NOT NULL,
  PRIMARY KEY (event_id, handler)
);

-- Idempotency-Key de comandos HTTP sensíveis (agendar, comprar, confirmar pagamento).
CREATE TABLE platform.idempotency_keys (
  scope        text        NOT NULL,
  key          text        NOT NULL,
  request_hash text        NOT NULL,
  response     jsonb,
  created_at   timestamptz NOT NULL,
  PRIMARY KEY (scope, key)
);
