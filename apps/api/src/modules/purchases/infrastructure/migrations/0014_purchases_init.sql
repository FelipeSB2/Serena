-- purchases (M05, F2.3): a compra com SNAPSHOT imutável das condições comerciais
-- (PackageTerms do catálogo congelado no aceite) e a máquina de estados que reage
-- ao pagamento. "Alterar o modelo depois NÃO muda o que foi contratado" (§7/M05).
-- Plano: docs/plans/2026-12-10-fase2-payments.md (§3 purchases, §4 fluxo §9.1)
CREATE SCHEMA IF NOT EXISTS purchases;

CREATE TABLE purchases.purchases (
  id                uuid PRIMARY KEY,
  professional_id   uuid        NOT NULL REFERENCES professionals.professionals(id),
  patient_id        uuid        NOT NULL,
  template_id       uuid        NOT NULL,
  -- PackageTerms congelado no aceite (templateId, templateVersion, name, sessions,
  -- sessionDurationMin, totalPriceCents, validityDays, issuedAt). jsonb imutável
  -- por convenção do domínio: nunca é reescrito após o INSERT.
  terms_snapshot    jsonb       NOT NULL,
  terms_accepted_at timestamptz NOT NULL,
  status            text        NOT NULL DEFAULT 'PENDING_PAYMENT'
                    CHECK (status IN ('PENDING_PAYMENT','ACTIVE','EXHAUSTED','EXPIRED','CANCELLED','REJECTED','REFUNDED')),
  activated_at      timestamptz NULL,
  -- validade do pacote: confirmação do pagamento + validityDays do snapshot (D-03).
  expires_at        timestamptz NULL,
  cancelled_at      timestamptz NULL,
  rejected_at       timestamptz NULL,
  refunded_at       timestamptz NULL,
  created_at        timestamptz NOT NULL,
  updated_at        timestamptz NOT NULL
);

-- Tela de compras do tenant (admin) e histórico do paciente.
CREATE INDEX purchases_by_tenant ON purchases.purchases (professional_id, status);
CREATE INDEX purchases_by_patient ON purchases.purchases (patient_id, created_at DESC);
-- Varredura do job D-13 (expire pendentes): só interessam as pendentes.
CREATE INDEX purchases_pending_due ON purchases.purchases (created_at) WHERE status = 'PENDING_PAYMENT';
