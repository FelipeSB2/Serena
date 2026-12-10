-- walking-skeleton: módulo TEMPORÁRIO (remover no início da Fase 1, ver README do módulo).
CREATE SCHEMA IF NOT EXISTS skeleton;

CREATE TABLE skeleton.probes (
  id         uuid PRIMARY KEY,
  email      text        NOT NULL,
  created_at timestamptz NOT NULL
);
