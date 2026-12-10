# identity

**Responsabilidade:** contas, autenticação, recuperação de senha, perfis (papéis) e autorização.
**Spec:** §2, §12.
**Estado:** ESQUELETO (Fase 0) — apenas `Role` e `Actor`. Implementação na Fase 1.
**Contrato público (alvo):** `authenticate`, `getActor`, `AuthGuard`, `RequireRole`, `authorize`.
**Eventos:** publica ➜ `UserRegistered.v1`, `PasswordResetRequested.v1` (planejado).
**Invariantes (alvo):** e-mail único case-insensitive; argon2id; token de recuperação de uso único e armazenado como hash;
resposta de recuperação não revela se o e-mail existe; rate limit e bloqueio progressivo.
**Depende de:** `shared-kernel`.
**Decisões em aberto:** D-09 (User global × Patient por profissional), D-10 (verificação de e-mail e 2FA) — resolver antes da Fase 1.
