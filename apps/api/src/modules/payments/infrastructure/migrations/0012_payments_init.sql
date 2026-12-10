-- payments (M06, F2.1): registro e ciclo de vida dos pagamentos — única porta de
-- entrada para gateways (no MVP o provider é MANUAL: a psicóloga confirma).
-- Invariantes do M06: confirmação é transição condicional (UPDATE ... WHERE
-- status='PENDING'); segunda confirmação = no-op; o pagamento guarda o valor
-- efetivamente contratado (amount_cents congelado na criação).
-- Plano: docs/plans/2026-12-10-fase2-payments.md
CREATE SCHEMA IF NOT EXISTS payments;

CREATE TABLE payments.payments (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id),
  patient_id      uuid        NOT NULL,
  reference_type  text        NOT NULL CHECK (reference_type IN ('purchase')),
  reference_id    uuid        NOT NULL,
  kind            text        NOT NULL DEFAULT 'CHARGE' CHECK (kind IN ('CHARGE','PARTIAL_REFUND')),
  amount_cents    integer     NOT NULL CHECK (amount_cents >= 0),
  currency        char(3)     NOT NULL DEFAULT 'BRL',
  method          text        NOT NULL DEFAULT 'MANUAL' CHECK (method IN ('MANUAL')),
  status          text        NOT NULL DEFAULT 'PENDING'
                  CHECK (status IN ('PENDING','CONFIRMED','REJECTED','CANCELLED','REFUNDED')),
  instructions    text        NOT NULL DEFAULT '',
  external_id     text        NULL,
  requested_at    timestamptz NOT NULL,
  confirmed_at    timestamptz NULL,
  confirmed_by    uuid        NULL,
  rejected_at     timestamptz NULL,
  rejected_reason text        NULL,
  cancelled_at    timestamptz NULL,
  refunded_at     timestamptz NULL,
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);

-- Uma cobrança por compra (e, no futuro D-04, um PARTIAL_REFUND por compra).
-- `patient_id` sem FK: o vínculo pertence ao purchases (F2.3), que valida no fluxo;
-- referências entre módulos são por identificador (§8.1 — sem FK cross-módulo,
-- exceto professionals, dono do tenant).
CREATE UNIQUE INDEX uq_payment_reference
  ON payments.payments (reference_type, reference_id, kind);

-- Histórico financeiro por tenant (tela de pagamentos) e por paciente.
CREATE INDEX payments_by_tenant_status ON payments.payments (professional_id, status);
CREATE INDEX payments_by_patient ON payments.payments (patient_id);
