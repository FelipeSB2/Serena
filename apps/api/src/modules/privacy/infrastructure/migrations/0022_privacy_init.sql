-- privacy (M14, F6.2): consentimentos versionados e direitos do titular (LGPD).
-- O consentimento é registrado no CADASTRO (spec §13.2); a exportação/anonimização
-- preserva registros financeiros e de atendimento exigidos por obrigação legal.
CREATE SCHEMA IF NOT EXISTS privacy;

CREATE TABLE privacy.consents (
  id          uuid PRIMARY KEY,
  patient_id  uuid NOT NULL,
  document    text        NOT NULL CHECK (document IN ('terms-of-use', 'privacy-policy')),
  version     integer     NOT NULL CHECK (version >= 1),
  origin      text        NOT NULL CHECK (origin IN ('SELF_SIGNUP', 'INVITE', 'ADMIN')),
  accepted_at timestamptz NOT NULL,
  created_at  timestamptz NOT NULL,
  -- Re-aceite da mesma versão é o mesmo fato: uma linha por (titular, documento, versão).
  CONSTRAINT uq_consents_subject_doc_version UNIQUE (patient_id, document, version)
);
CREATE INDEX consents_by_patient ON privacy.consents (patient_id, accepted_at DESC);

CREATE TABLE privacy.data_subject_requests (
  id           uuid PRIMARY KEY,
  patient_id   uuid NOT NULL,
  kind         text        NOT NULL CHECK (kind IN ('EXPORT', 'ANONYMIZE')),
  status       text        NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'COMPLETED', 'FAILED')),
  requested_by text        NOT NULL,
  requested_at timestamptz NOT NULL,
  completed_at timestamptz,
  result       jsonb,
  error        text
);
CREATE INDEX requests_by_patient ON privacy.data_subject_requests (patient_id, requested_at DESC);
