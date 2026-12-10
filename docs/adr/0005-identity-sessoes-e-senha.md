# ADR 0005 — Identity: sessões opacas, argon2id e políticas de senha/bloqueio

- **Status:** aceito
- **Data:** 2026-12-10
- **Módulos afetados:** identity, notifications, platform (config), shared-kernel (nenhuma mudança)

## Contexto

A Fase 1 começa pelo `identity` (M01). O plano (seção 7/M01 e §13.1) exige: e-mail único case-insensitive, argon2id, tokens de recuperação de uso único hasheados, resposta de recuperação que não revela existência de conta, rate limit e bloqueio progressivo, sessão por cookie `HttpOnly`/`Secure`/`SameSite` com rotação de refresh. Decisões em aberto relevantes: D-09 (User global × Patient por profissional), D-10 (verificação de e-mail e 2FA).

## Decisão

1. **Sessões opacas em banco, não JWT.** Cada login cria uma linha em `identity.sessions`; o cliente recebe dois tokens aleatórios (256 bits, base64url): _access_ (20 min) e _refresh_ (30 dias). O banco guarda apenas o **SHA-256** de cada um. O `POST /v1/auth/refresh` **rotaciona os dois tokens na mesma linha** (reuso do refresh antigo ⇒ 401). Logout e troca de senha revogam sessões (`revoked_at`).
2. **Cookies:** `serena_access` (Path=/) e `serena_refresh` (Path=/v1/auth), ambos `HttpOnly` + `SameSite=Lax`; `Secure` ligado por configuração (`COOKIE_SECURE`, obrigatório em produção). CSRF é mitigado por SameSite + API exclusivamente JSON same-origin (sem CORS cross-origin); double-submit token fica registrado para quando houver front em origem distinta.
3. **argon2id via `@node-rs/argon2`** (binários napi-rs pré-compilados — sem node-gyp, funciona no `node:22-slim` do Dockerfile e no CI). Parâmetros OWASP: memória 19456 KiB, iterações 2, paralelismo 1. A porta `PasswordHasher` fica em `application/`; a troca de implementação não toca o domínio.
4. **Política de senha (NIST 800-63B):** mínimo **12**, máximo 128, sem regras de composição arbitrárias; lista interna de senhas triviais bloqueadas (`password`, `123456789012`, `qwertyuiop12`, etc.). Regra pura em `domain/password-policy.ts`.
5. **Bloqueio progressivo por conta:** tentativas falhas acumulam em `failed_attempts`; ao atingir 5 ⇒ bloqueio 15 min, 10 ⇒ 60 min, 15+ ⇒ 24 h (`domain/lockout-policy.ts`, puro e tabelado). Login bem-sucedido zera o contador. Respostas de login não distinguem e-mail inexistente de senha errada (`INVALID_CREDENTIALS`); conta bloqueada responde `ACCOUNT_LOCKED` com `retryAfter` (informação própria do titular, aceitável).
6. **Recuperação de senha:** token de 32 bytes, expiração **60 min**, **uso único**, guardado como SHA-256. `POST /v1/auth/password/forgot` sempre responde **202** (não revela existência). Reenvio limitado a 1 e-mail a cada **2 min** por conta. `POST /v1/auth/password/reset` consome o token, troca a senha e **revoga todas as sessões** do usuário.
7. **Comunicação do e-mail de recuperação:** `identity` publica `PasswordResetRequested.v1` (payload `{userId, resetToken}`) no outbox; o **handler vive em `notifications`** e resolve o destinatário pela porta **`RecipientDirectory`** (`getContactEmail(userId)`), cuja implementação é fornecida pelo composition root a partir de `identity` (tipagem estrutural — `notifications` não importa código de `identity`, evitando ciclo no grafo de módulos). `dedupe_key = password-reset:<userId>:<hash12 do token>`.
8. **D-09 acatado:** `User` é global (e-mail único); `Patient` por profissional virá em M03. Enquanto M02 (`professionals`) não existir, `Actor.professionalId` é `string | null` (P-07).
9. **D-10 faseado:** verificação de e-mail (F1.2) e 2FA TOTP para a profissional (F1.3) ficam como tarefas explícitas da Fase 1 — a decisão de incluí-los está tomada; a implementação é incremental.
10. **Verificação de e-mail (F1.2, implementada):** token idêntico ao de recuperação (32 bytes, SHA-256 no banco, uso único), TTL 24 h, criado e publicado (`EmailVerificationRequested.v1` `{userId, verificationToken}`) **na mesma transação do cadastro**; reenvio por `POST /v1/auth/email/verify/resend` é **neutro** com cooldown de 2 min por conta e no-op para conta já verificada; `POST /v1/auth/email/verify` consome o token e grava `email_verified_at` (códigos distintos `EMAIL_VERIFY_TOKEN_INVALID`/`EXPIRED`); `GET /v1/auth/me` expõe `emailVerifiedAt`. **Verificação não bloqueia login** no MVP — o front cobra a pendência via `/me`; exigência efetiva (ex.: agendar) é critério de negócio a definir em F1.6/F3. Handler do e-mail vive em `notifications` (`identity.email-verification`), mesmo modelo do reset. Detalhes: [docs/plans/2026-12-10-fase1-email-verification.md](../plans/2026-12-10-fase1-email-verification.md).

## Alternativas consideradas

1. **JWT de acesso stateless** — evita 1 query por request, mas complica revogação imediata (logout) e troca de senha; custo da query é irrelevante no MVP.
2. **Sessão única com renovação deslizante (sem par access/refresh)** — menos tabelas/rotas, mas sem rotação de refresh exigida pelo plano (§13.1).
3. **argon2 nativo (`argon2` do npm)** — exige toolchain de build; `@noble/hashes` (JS puro) é ordens de magnitude mais lento para argon2id.
4. **Enfileirar o e-mail de reset direto no caso de uso (`identity → notifications`)** — criaria ciclo com o `RecipientDirectory` futuro (`notifications → identity`); descartado pelo handler em `notifications`.

## Consequências

Positivas: logout/revogação reais; segredos só como hash no banco; grafo de módulos segue acíclico; políticas puras testáveis em tabela.

Negativas/risco: o token de recuperação transita no payload do evento (outbox) e da notificação — janela de exposição de até 60 min para quem tiver acesso de leitura ao banco; mitigado por uso único + expiração curta, e a retenção/limpeza do outbox fica registrada para a Fase 6 (P-05 em `docs/PROJECT.md`). Bloqueio apenas por conta (P-06). O `refresh` rotacionado apresentado fora de ordem não detecta roubo (limitação aceita no MVP — sem histórico de tokens por sessão).
