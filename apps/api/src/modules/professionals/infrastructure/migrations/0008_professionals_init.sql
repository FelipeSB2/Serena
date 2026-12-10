-- professionals (M02, F1.4): o tenant do sistema — identidade de exibição do profissional,
-- fuso horário (D-14) e situação. Plano: docs/plans/2026-12-10-fase1-professionals.md.
CREATE SCHEMA IF NOT EXISTS professionals;

CREATE TABLE professionals.professionals (
  id             uuid PRIMARY KEY,
  -- 1:1 no MVP (D-F1.4-1): "1 profissional no MVP, modelo nasce multi-tenant" (plano §1).
  user_id        uuid        NOT NULL REFERENCES identity.users(id),
  display_name   text        NOT NULL,
  -- Registro profissional (ex.: CRP). Opcional (D-F1.4-2); formato validado no domínio.
  registry_code  text,
  -- D-14: fuso POR profissional, padrão do Brasil; persistência continua em UTC (§3.7).
  timezone       text        NOT NULL DEFAULT 'America/Sao_Paulo',
  status         text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  -- Convenção §8.3: bloqueio otimista onde houver edição concorrente (PATCH do perfil).
  version        integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  created_at     timestamptz NOT NULL,
  updated_at     timestamptz NOT NULL
);

CREATE UNIQUE INDEX uq_professionals_user ON professionals.professionals (user_id);
