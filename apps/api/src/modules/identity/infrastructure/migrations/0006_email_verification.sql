-- identity (M01) — F1.2: verificação de e-mail no cadastro (D-10, ADR-0005 §6 análogo).
-- users.email_verified_at já existe desde a 0004.
CREATE TABLE identity.email_verification_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES identity.users(id),
  token_hash  text        NOT NULL UNIQUE,            -- sha256 (hex); o token bruto só existe no e-mail
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,                            -- uso único
  created_at  timestamptz NOT NULL
);
CREATE INDEX evt_by_user_open ON identity.email_verification_tokens (user_id) WHERE used_at IS NULL;
