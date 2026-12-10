# Plano — Fase 1 / F1.1: módulo `identity` (núcleo de autenticação)

> **Data:** 2026-12-10 · **Status:** em implementação · **ADR:** [0005](../adr/0005-identity-sessoes-e-senha.md)
> **Referências do plano:** seções 7/M01, 9, 10, 13.1; decisões D-09, D-10 (§18).

## 1. Problema

A Fase 0 entregou a fundação (outbox, idempotência, transações, notificações), mas não há autenticação — `identity` é um esqueleto (`ROLES`, `Actor`). Nenhum fluxo de negócio pode existir sem ator autenticado (critério de saída do M01), e o `walking-skeleton` só pode ser removido quando houver o primeiro fluxo real de e-mail (recuperação de senha).

## 2. Solução proposta

Implementar o núcleo do `identity` com: registro, login, sessões opacas com rotação de refresh, logout, recuperação de senha por e-mail (primeiro fluxo real de notificação), troca de senha, bloqueio progressivo e `AuthGuard`/`RequireRole` reutilizáveis. Decisões detalhadas no ADR-0005 (sessões opacas; argon2id `@node-rs/argon2`; política de senha NIST; cookies `HttpOnly SameSite=Lax`; `RecipientDirectory` com tipagem estrutural para evitar ciclo `identity ↔ notifications`).

## 3. Módulos envolvidos e alterações

| Módulo             | Alteração                                                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identity`         | Novo: migração `0004`, domínio (políticas puras, tokens, `User`), aplicação (7 casos de uso + serviço de sessões + portas), infra (repositório PG, hasher argon2id), interface (controller `/v1/auth/*`, cookies, guard), módulo Nest, testes |
| `notifications`    | Porta `RecipientDirectory`; handler de `PasswordResetRequested.v1`; template `identity.password-reset`; option `appBaseUrl` no `register()`                                                                                                   |
| `platform`         | Config: novas variáveis (§6); wiring no `app.module.ts` (ligação `identity → notifications` via composition root)                                                                                                                             |
| `shared-kernel`    | Nenhuma mudança                                                                                                                                                                                                                               |
| `walking-skeleton` | **Remover** (código + migração `0005_skeleton_drop.sql` + registro no `app.module.ts` + README), após os testes E2E de recuperação de senha passarem                                                                                          |

## 4. Modelo de dados (migração `0004_identity_init.sql`)

```
identity.users              — id, email (único por lower(email)), name, role, status,
                              password_hash, email_verified_at (F1.2), failed_attempts,
                              locked_until, password_changed_at, created_at, updated_at
identity.sessions           — id, user_id FK, access_token_hash UNIQUE, access_expires_at,
                              refresh_token_hash UNIQUE, refresh_expires_at, created_at,
                              last_used_at, revoked_at, user_agent, created_ip
identity.password_reset_tokens — id, user_id FK, token_hash UNIQUE, expires_at, used_at, created_at
```

Invariantes no banco: unicidade de e-mail case-insensitive; hashes únicos; tokens de uso único (`used_at`); sem PII além do necessário (nome + e-mail).

## 5. Contratos

### API (`/v1`, erros em problem+json com `code` estável)

| Rota                                                                    | Comportamento                                                                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `POST /v1/auth/register` `{name, email, password}`                      | 201 `{userId}` · 409 `EMAIL_ALREADY_REGISTERED` · 400 `INVALID_BODY`/`WEAK_PASSWORD`   |
| `POST /v1/auth/login` `{email, password}`                               | 200 `{user}` + cookies · 401 `INVALID_CREDENTIALS`/`ACCOUNT_LOCKED` (com `retryAfter`) |
| `POST /v1/auth/refresh` (cookie `pm_refresh`)                           | 200 + cookies rotacionados · 401 `SESSION_EXPIRED`                                     |
| `POST /v1/auth/logout` (cookie `pm_access`)                             | 204 (idempotente)                                                                      |
| `POST /v1/auth/password/forgot` `{email}`                               | **202 sempre** (neutro)                                                                |
| `POST /v1/auth/password/reset` `{token, newPassword}`                   | 204 · 401 `RESET_TOKEN_INVALID`/`RESET_TOKEN_EXPIRED` · 400 `WEAK_PASSWORD`            |
| `POST /v1/auth/password/change` (auth) `{currentPassword, newPassword}` | 204 · 401 `INVALID_CREDENTIALS` · revoga as **outras** sessões                         |
| `GET /v1/auth/me` (auth)                                                | 200 `{actor, user}`                                                                    |

### Eventos

- Publicados: `UserRegistered.v1` `{userId}` (sem handler de e-mail — fora da spec §10); `PasswordResetRequested.v1` `{userId, resetToken}`.
- Consumidos (por `notifications`): `PasswordResetRequested.v1` → e-mail neutro com link `<appBaseUrl>/redefinir-senha?token=…`, expira em 60 min.

### public-api do identity

`ROLES`, `Actor`, `AuthGuard`, `RequireRole`, `ContactDirectory` (para o `RecipientDirectory`), tokens de DI.

## 6. Configuração (`.env.example` atualizado)

`SESSION_TTL_MIN=20` · `REFRESH_TTL_DAYS=30` · `RESET_TOKEN_TTL_MIN=60` · `RESET_RESEND_COOLDOWN_SEC=120` · `COOKIE_SECURE=false` · `APP_BASE_URL=http://localhost:5173` (base do front, para links de e-mail).

## 7. Testes

- **Unit (puro):** política de senha (curta/longa/trivial/ok); política de bloqueio (4/5/9/10/14/15 tentativas); formato/unicidade de tokens.
- **Integração (HTTP + PostgreSQL real, sem mock):** registro→login→me→refresh→logout→me 401; e-mail duplicado 409; 5 senhas erradas ⇒ 6ª bloqueada mesmo com senha correta; forgot de conta inexistente = 202 e nenhuma notificação; forgot de conta existente = 202 + notificação com link; reenvio < 2 min não duplica; reset válido troca senha e revoga sessões; token reutilizado/expirado rejeitado; troca de senha revoga outras sessões; `/me` sem cookie 401; cookies `HttpOnly`+`SameSite=Lax`.
- **Arquitetura:** `pnpm arch` continua verde (não criar dependência `identity → notifications`).

## 8. Riscos e mitigações

| Risco                                               | Mitigação                                                                                     |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| Token de reset exposto em outbox/notificação (P-05) | Uso único + 60 min + hash no banco; retenção do outbox na Fase 6                              |
| Ciclo de módulos `identity ↔ notifications`         | Handler em `notifications` + porta estrutural ligada no composition root (ADR-0005 §7)        |
| argon2id nativo quebrar build (alpine/slim)         | `@node-rs/argon2` com binários pré-compilados; validado no build local                        |
| Timing attack distinguindo e-mail existente         | Hash dummy + mesmo caminho de erro `INVALID_CREDENTIALS`                                      |
| Remoção do walking-skeleton quebrar testes          | Remover módulo + DROP em nova migração `0005`; teste E2E substituído pelo fluxo real de reset |

## 9. Critérios de conclusão

- [x] Migração `0004` aplicável do zero e idempotente em base existente (validado nas duas formas).
- [x] Todos os endpoints da §5 respondendo conforme contrato, com cookies corretos.
- [x] Fluxo completo de recuperação de senha com notificação entregue (canal de teste) — **primeiro fluxo real de e-mail**.
- [x] Bloqueio progressivo e neutralidade do `forgot` cobertos por testes.
- [x] `pnpm format:check && lint && typecheck && test:unit && arch && test (integração) && build` verdes (80 testes: 39 unit + 41 integração).
- [x] `walking-skeleton` removido (código, schema via migração `0005`, rota, wiring) e suíte verde sem ele.
- [x] READMEs (`identity`, `notifications`, raiz) e `docs/PROJECT.md` atualizados.

### Achados durante a implementação (registrados para futuro)

- **Transação × contador de falhas:** a 1ª versão gravava o contador de tentativas falhas dentro da transação que o próprio erro fazia rollback — o bloqueio nunca acumulava. Corrigido com transação própria + incremento atômico (`UPDATE ... SET failed_attempts = failed_attempts + 1 RETURNING`), que também elimina corrida entre tentativas paralelas.
- **Injeção sem `emitDecoratorMetadata`:** o `AuthGuard` injetava por tipo; sem metadata (ADR-0001 §3) o Nest entregava `undefined`. Corrigido com `@Inject(IDENTITY_TOKENS.SESSIONS)` / `@Inject(Reflector)` explícitos.
- **Teste E2E de módulo deve viver no composition root:** o teste que sobe a `AppModule` inteira não pode ficar em `src/modules/<modulo>/__tests__/` (regra de arquitetura `modules-do-not-import-platform-or-app`) — movido para `src/__tests__/`.
- **argon2 `Algorithm` é `const enum`:** incompatível com `isolatedModules`; o algoritmo default de `hash()` já é argon2id, portanto omitido explicitamente.

## 10. Estado da implementação

Concluída na sessão de 2026-12-10 (commits `feat(identity)` e ajustes associados). Pendências de follow-up registradas no kanban de `docs/PROJECT.md` §3: F1.2 (verificação de e-mail), F1.3 (2FA TOTP), F1.4 (`professionals` + seed).
