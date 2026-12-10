-- patients (M03, F1.5): cadastro e situação dos pacientes — SOMENTE dados administrativos.
-- Plano: docs/plans/2026-12-10-fase1-patients.md · Invariantes: sem duplicidade por e-mail
-- por tenant; NUNCA excluir fisicamente (status); CPF cifrado por campo com índice cego (§13.1).
CREATE SCHEMA IF NOT EXISTS patients;

CREATE TABLE patients.patients (
  id              uuid PRIMARY KEY,
  professional_id uuid        NOT NULL REFERENCES professionals.professionals(id),
  -- D-09: User é global; Patient é POR profissional. NULL = cadastrado offline pela
  -- psicóloga; o autocadastro posterior adota a linha (claim, D-F1.5-6).
  user_id         uuid        REFERENCES identity.users(id),
  full_name       text        NOT NULL,
  email           text        NOT NULL,
  phone           text,
  -- §13.1: CPF cifrado por campo (AES-256-GCM, FIELD_ENC_KEY) + índice cego para busca
  -- (HMAC-SHA256 dos dígitos). O valor em claro nunca sai do banco nem da API.
  cpf_enc         bytea,
  cpf_blind       text,
  birth_date      date,
  status          text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  version         integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at      timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL
);

-- Invariante do M03 (§8.2): e-mail único POR TENANT (D-09 — User global, Patient por profissional).
CREATE UNIQUE INDEX uq_patient_email_per_tenant ON patients.patients (professional_id, lower(email));

-- Busca por nome no próprio tenant (searchPatients).
CREATE INDEX patients_by_tenant_name ON patients.patients (professional_id, lower(full_name));

-- Integridade: um user não pode ser paciente do mesmo tenant duas vezes.
CREATE UNIQUE INDEX uq_patient_user_per_tenant ON patients.patients (professional_id, user_id)
  WHERE user_id IS NOT NULL;
