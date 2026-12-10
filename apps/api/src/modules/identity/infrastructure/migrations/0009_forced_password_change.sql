-- F1.4: senha inicial que força troca no primeiro login (seed da profissional).
-- Padrão do challenge 2FA (F1.3): token opaco, hash sha256 no banco, uso único, TTL curto —
-- nenhuma sessão é emitida antes da troca. Plano: docs/plans/2026-12-10-fase1-professionals.md.
ALTER TABLE identity.users
  ADD COLUMN must_change_password boolean NOT NULL DEFAULT false;

CREATE TABLE identity.initial_change_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES identity.users(id),
  token_hash  text        NOT NULL UNIQUE,   -- sha256 (hex); o token bruto só existe na resposta do login
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,                   -- uso único
  created_at  timestamptz NOT NULL
);
CREATE INDEX ict_by_user_open ON identity.initial_change_tokens (user_id) WHERE used_at IS NULL;
