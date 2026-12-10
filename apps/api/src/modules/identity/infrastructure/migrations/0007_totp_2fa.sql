-- identity (M01) — F1.3: 2FA TOTP (D-10, ADR-0005 §11).
-- users.totp_secret_enc/totp_enabled_at: NULL = 2FA não configurado/desativado.
-- totp_secret_enc = nonce(12B) || ciphertext || tag(16B), AES-256-GCM com chave de config
-- (TOTP_ENC_KEY) — o secret NUNCA em claro no banco (plano F1.3 D-F1.3-2).
ALTER TABLE identity.users
  ADD COLUMN totp_secret_enc  bytea,
  ADD COLUMN totp_enabled_at  timestamptz;

-- Códigos de recuperação: exibidos uma única vez na ativação/regeneração; banco guarda só o hash.
CREATE TABLE identity.two_fa_recovery_codes (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES identity.users(id),
  code_hash  text NOT NULL UNIQUE,            -- sha256 (hex) do código normalizado
  used_at    timestamptz,                     -- uso único
  created_at timestamptz NOT NULL
);
CREATE INDEX trc_by_user_open ON identity.two_fa_recovery_codes (user_id) WHERE used_at IS NULL;

-- Desafio intermediário do login em duas etapas (senha ok → 2FA ok): opaco, TTL curto, uso único.
CREATE TABLE identity.two_fa_challenges (
  id         uuid PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES identity.users(id),
  token_hash text NOT NULL UNIQUE,            -- sha256 (hex); o bruto só vai na resposta do login
  expires_at timestamptz NOT NULL,
  used_at    timestamptz,
  created_at timestamptz NOT NULL
);
CREATE INDEX tfc_by_user ON identity.two_fa_challenges (user_id);
