-- identity (M01): contas, sessões opacas e tokens de recuperação de senha (ADR-0005).
CREATE SCHEMA IF NOT EXISTS identity;

CREATE TABLE identity.users (
  id                  uuid PRIMARY KEY,
  email               text        NOT NULL,
  name                text        NOT NULL,
  role                text        NOT NULL CHECK (role IN ('PATIENT','PROFESSIONAL','STAFF')),
  status              text        NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','DISABLED')),
  password_hash       text        NOT NULL,
  email_verified_at   timestamptz,                    -- F1.2: verificação de e-mail
  failed_attempts     integer     NOT NULL DEFAULT 0 CHECK (failed_attempts >= 0),
  locked_until        timestamptz,
  password_changed_at timestamptz NOT NULL,
  created_at          timestamptz NOT NULL,
  updated_at          timestamptz NOT NULL
);

-- D-09: User é GLOBAL (e-mail único case-insensitive); Patient por profissional vive em M03.
CREATE UNIQUE INDEX uq_users_email ON identity.users (lower(email));

CREATE TABLE identity.sessions (
  id                   uuid PRIMARY KEY,
  user_id              uuid        NOT NULL REFERENCES identity.users(id),
  access_token_hash    text        NOT NULL UNIQUE,   -- sha256 (hex) do token opaco
  access_expires_at    timestamptz NOT NULL,
  refresh_token_hash   text        NOT NULL UNIQUE,
  refresh_expires_at   timestamptz NOT NULL,
  created_at           timestamptz NOT NULL,
  last_used_at         timestamptz NOT NULL,
  revoked_at           timestamptz,
  user_agent           text,
  created_ip           inet
);
CREATE INDEX sessions_by_user_active ON identity.sessions (user_id) WHERE revoked_at IS NULL;

CREATE TABLE identity.password_reset_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES identity.users(id),
  token_hash  text        NOT NULL UNIQUE,            -- sha256 (hex); o token bruto só existe no e-mail
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,                            -- uso único
  created_at  timestamptz NOT NULL
);
CREATE INDEX prt_by_user_open ON identity.password_reset_tokens (user_id) WHERE used_at IS NULL;
