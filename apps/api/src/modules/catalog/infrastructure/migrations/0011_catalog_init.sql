-- catalog (M04, F1.6): modelos comerciais de pacote — preço, sessões e validade por tenant.
-- Invariantes do M04: sessões/duração/validade > 0; valor ≥ 0; editar o modelo NÃO afeta
-- pacotes já adquiridos (garantido pelo snapshot PackageTerms consumido pelo M05).
-- Plano: docs/plans/2026-12-10-fase1-catalog.md
CREATE SCHEMA IF NOT EXISTS catalog;

CREATE TABLE catalog.package_templates (
  id                   uuid PRIMARY KEY,
  professional_id      uuid        NOT NULL REFERENCES professionals.professionals(id),
  name                 text        NOT NULL,
  description          text        NOT NULL DEFAULT '',
  sessions             integer     NOT NULL CHECK (sessions > 0),
  session_duration_min integer     NOT NULL CHECK (session_duration_min > 0),
  total_price_cents    integer     NOT NULL CHECK (total_price_cents >= 0),
  validity_days        integer     NOT NULL CHECK (validity_days > 0),
  status               text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  version              integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at           timestamptz NOT NULL,
  updated_at           timestamptz NOT NULL
);

-- Nome único dentro do tenant (UI e busca previsíveis; case-insensitive).
CREATE UNIQUE INDEX uq_template_name_per_tenant ON catalog.package_templates (professional_id, lower(name));

-- Listagem ativa (o paciente só enxerga ACTIVE).
CREATE INDEX templates_by_tenant_active ON catalog.package_templates (professional_id) WHERE status = 'ACTIVE';
