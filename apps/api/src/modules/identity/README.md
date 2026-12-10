# identity

**Responsabilidade:** contas, autenticação, sessões, recuperação de senha, perfis (papéis) e autorização.
**Spec:** §2, §12.
**Estado:** F1.1 e F1.2 implementadas. Falta da Fase 1: 2FA TOTP para a profissional (F1.3).
**Contrato público:** `ROLES`, `Actor`, `AuthGuard`, `RequireRole`, `ContactDirectory`, `SessionService`, `IdentityModule`, `IDENTITY_TOKENS`, políticas de senha/bloqueio, eventos `UserRegistered.v1`/`PasswordResetRequested.v1`/`EmailVerificationRequested.v1`.
**Eventos:** publica ➜ `UserRegistered.v1` `{userId}` (sem consumidor de e-mail — fora da spec §10), `PasswordResetRequested.v1` `{userId, resetToken}` e `EmailVerificationRequested.v1` `{userId, verificationToken}` (consumidos por `notifications`) · consome ⬅ —
**Invariantes:** e-mail único case-insensitive (`UNIQUE (lower(email))`); senha com **argon2id** (m=19456, t=2, p=1) via `@node-rs/argon2`; política de senha NIST 800-63B (12–128, sem composição arbitrária, lista trivial bloqueada); tokens de sessão/recuperação de 256 bits com **apenas SHA-256 no banco**; refresh com **rotação** (reuso do anterior ⇒ 401); token de recuperação **uso único**, 60 min, cooldown de reenvio 2 min; resposta de `forgot` **nunca revela** existência de conta; bloqueio progressivo (5/10/15 tentativas ⇒ 15 min/1 h/24 h); login com e-mail inexistente percorre o mesmo caminho (hash dummy + mesmo erro); token de verificação de e-mail **uso único**, 24 h, cooldown de reenvio 2 min, resposta de reenvio **neutra** (conta inexistente/já verificada = mesmo 202); verificação **não bloqueia login** (F1.2).
**Sessões:** opacas em banco (`identity.sessions`) — access 20 min + refresh 30 dias em cookies `HttpOnly` `SameSite=Lax` (`Secure` via `COOKIE_SECURE`); logout/troca de senha revogam sessões; reset revoga TODAS.
**Depende de:** `shared-kernel`. (Os e-mails de recuperação e verificação são enviados por `notifications`, que resolve o destinatário pela porta `RecipientDirectory` ligada no composition root — sem dependência direta entre módulos.)
**Tabelas (schema `identity`):** `users`, `sessions`, `password_reset_tokens`, `email_verification_tokens`.
**Decisões:** [ADR-0005](../../../docs/adr/0005-identity-sessoes-e-senha.md) · planos [docs/plans/2026-12-10-fase1-identity.md](../../../docs/plans/2026-12-10-fase1-identity.md) e [docs/plans/2026-12-10-fase1-email-verification.md](../../../docs/plans/2026-12-10-fase1-email-verification.md).
**Como testar:** `pnpm test:unit` (políticas puras) e `pnpm test` (fluxos HTTP completos com PostgreSQL real).
