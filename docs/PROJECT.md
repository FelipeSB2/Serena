# Serena — Registro do Projeto (continuidade)

> **Propósito:** este é o documento central de continuidade. Qualquer sessão nova começa aqui.
> Última atualização: 2026-12-11 (sessão 10 — F1.7 completa: convite ao paciente offline + OpenAPI 3.1 com drift-check no CI) · Mantenedor: agente de continuidade
> Documentos irmãos: [Plano de desenvolvimento](../../../upload/PsicoManager_Plano_de_Desenvolvimento.md) (fonte da verdade funcional) · `docs/adr/` (decisões estruturais) · `docs/plans/` (planos de ações complexas)

---

## 1. Estado atual (visão de alto nível)

| Fase (plano §15)               | Estado                   | Observações                                                                                                                                                                                                                                                                |
| ------------------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **0 — Fundação**               | **Concluída e validada** | Walking skeleton cumpriu seu papel e foi removido na F1.1                                                                                                                                                                                                                  |
| **1 — Identidade e cadastros** | **Em andamento**         | **F1.1 `identity`, F1.2 e-mail, F1.3 2FA, F1.4 `professionals`, F1.5 `patients` e F1.6 `catalog` concluídas**; F1.7 majoritariamente concluída (contracts Zod + SPAs `web-patient`/`web-admin` + testes de UI Playwright — pendente apenas export OpenAPI + InvitePatient) |
| 2–6                            | Não iniciadas            | Telas de demonstração das Fases 2–6 já existem nas SPAs (fixtures sinalizados)                                                                                                                                                                                             |

**Validação executada em 2026-12-10 (sessão 1, ambiente local, PostgreSQL 16 real):**
`pnpm install` ok (após fix do `allowBuilds`) · `format:check`, `lint`, `typecheck`, `arch` ok · 80 testes passando (39 unit + 41 integração) · `build` ok · migrações aplicadas do zero e incremental · API sobe (`/healthz`, `/readyz`) · fluxo real de recuperação de senha validado ponta a ponta (endpoint → identity → DB → outbox → job → e-mail) · idempotência de API verificada no diagnóstico da Fase 0.

**Validação executada em 2026-12-10 (sessão 2, sandbox):** pipeline completo revalidado com **81 testes** (novo teste do `GET /`) · migrações do zero revalidadas (após reset do banco dev — ver §4 P-08) · **smoke test HTTP real pela porta 3000**: register 201 → login 200 (cookies HttpOnly) → `/me` 200/401 → forgot 202 → outbox 100% `PUBLISHED` → notificação `SENT` → e-mail mascarado no log → logout 204 → `/me` 401 · preview do painel validado (`{"status":"ready"}`).

**Validação da sessão 2, parte 2 (interface de envio GitHub + recuperação P-11):** pipeline **95 testes** (14 novos: executor git real com remoto local bare + HTTP das ferramentas) · push real via HTTPS/GitHub exercitado com credencial falsa (auth rejeitada como esperado, saída sanitizada) · **auditoria forense: zero exposições da credencial** (arquivos, log, `.git/config`, `/tmp`, `cmdline` de processos) · migrações/estado do DB preservados após recycle.

**Validação da sessão 3 (renomeio → Serena):** renomeio integral (pacotes `serena`/`@serena/api`, cookies `serena_*`, branding, CI, docker, role/bancos do PG embutido) · pipeline completo verde (**95 testes**, arch 98 módulos/0 violações) · migrações aplicadas do zero no banco novo (`serena`) · smoke real: register 201 → login 200 com cookies `serena_access`/`serena_refresh` `HttpOnly` · `GET /` serve "Serena API" · auditoria `rg`: nome antigo apenas em referências históricas e no nome do arquivo do plano-fonte.

**Validação da sessão 3, parte 3 (F1.2 verificação de e-mail):** pipeline completo verde (**104 testes** — 9 novos) · migração `0006` aplicada no banco dev · smoke real na 3000: register 201 (e-mail de verificação no outbox) → `POST /v1/auth/email/verify` 204 → login 200 → `/me` com `emailVerifiedAt` preenchido.

**Ambiente de trabalho (não versionado no repo):**

- Projeto em `/home/z/my-project/serena` (renomeado de `psicomanager` na sessão 3; achatado na sessão 2).
- PostgreSQL 16 portável em `/home/z/my-project/.postgres` (usuário `serena`, porta `54329`, bancos `serena` e `serena_test`), levantado por `scripts/setup-postgres.sh`.
- **Scripts do workspace** (raiz `/home/z/my-project/scripts/`): `pnpm.sh` (resolve o pnpm 12.28 sem instalação global, com shim p/ chamadas aninhadas), `quality-pipeline.sh` (o mesmo pipeline do CI), `run-api.sh` (migra + sobe a API detached na porta 3000, log em `logs/api.log`).
- A porta 3000 é a única exposta pelo painel de preview do sandbox; `GET /` serve um índice HTML legível (status + endpoints).
- O sandbox injeta `DATABASE_URL` próprio no ambiente (template do workspace) — `run-api.sh` exporta a URL correta explicitamente, pois env real vence `--env-file`.
- Sem Docker disponível no sandbox; o `docker-compose.yml` do projeto permanece a forma canônica fora daqui.
- **Modelo de entrega (sessão 2):** sandbox rodando/testado + GitHub privado como fonte da verdade — ver [`docs/runbooks/github-privado.md`](runbooks/github-privado.md) e [`docs/plans/2026-12-10-entrega-sandbox-github.md`](plans/2026-12-10-entrega-sandbox-github.md). Push inicial pendente de ação do usuário (repo + PAT).

## 2. O que existe hoje (código × documentação)

### 2.1. Implementado e validado (Fase 0)

| Módulo                | Conteúdo                                                                                                                                                                                                                                                                                                                                      | Conforme plano?                           |
| --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `shared-kernel` (M00) | `Money`, `Clock`/`FixedClock`, `UuidV7Generator` (monotônico), `DomainError`/`Result`, `TransactionManager` (Unit of Work com `AsyncLocalStorage` + `app.professional_id`), Outbox (`PgOutbox` + `OutboxDispatcher` com `SKIP LOCKED`, backoff, `DEAD`), `IdempotencyService`, migrador SQL (checksum + advisory lock), logger, `JobRegistry` | Sim — completo                            |
| `notifications` (M11) | Fila transacional (`dedupe_key` único, claim com visibility timeout, retentativas, `DEAD`), portas `NotificationChannel` e `RecipientDirectory`, canais `console`/`memory`, suíte de contrato de canal, handler de `PasswordResetRequested.v1` + template de redefinição                                                                      | Sim — infra + 1º fluxo real               |
| `identity` (M01)      | **F1.1 completa** — ver §2.2                                                                                                                                                                                                                                                                                                                  | Sim                                       |
| `walking-skeleton`    | **Removido** na F1.1 (migração `0005` descarta o schema; critério do README da Fase 0 cumprido)                                                                                                                                                                                                                                               | Sim                                       |
| `platform` (M17)      | Config Zod, `JobScheduler` (ADR-0004), HTTP (problem+json RFC 9457, request-id, `/healthz` `/readyz`), CLI `migrate`, pino                                                                                                                                                                                                                    | Sim                                       |
| CI/CD                 | GitHub Actions: format/lint/typecheck/testes/arch/migrações-do-zero/gitleaks/CodeQL/build de container                                                                                                                                                                                                                                        | Sim (ver §4 — instalação precisou de fix) |
| Testes                | Unit (39) + integração com PG real (41) + **testes negativos de arquitetura** (garantem que o depcruise realmente barra violações)                                                                                                                                                                                                            | Sim                                       |

Conclusão do confronto código × doc: **a documentação representava fielmente o código**. Os READMEs de módulo e ADRs estavam consistentes; a única fragilidade real era o bloqueio de builds do pnpm (§4 P-01).

### 2.2. Implementado nesta sessão (F1.1 — `identity`)

Migração `0004` (`identity.users`, `identity.sessions`, `identity.password_reset_tokens`) e `0006` (`identity.email_verification_tokens`) · domínio (política de senha NIST 800-63B, bloqueio 5/10/15 → 15 min/1 h/24 h, tokens opacos 256 bits com SHA-256 no banco) · aplicação (`Register` — emite verificação de e-mail na mesma transação, `Login`, `SessionService` com rotação de refresh, `RequestPasswordReset`, `ResetPassword`, `ChangePassword`, `VerifyEmail`, `SendEmailVerification`; `AuthGuard`/`RequireRole`) · infra (repositório PG, hasher argon2id `@node-rs/argon2`) · interface (`POST /v1/auth/*` incl. `email/verify` e `email/verify/resend`, cookies `HttpOnly` `SameSite=Lax`) · eventos `UserRegistered.v1`, `PasswordResetRequested.v1` e `EmailVerificationRequested.v1`. Detalhes, contratos e achados técnicos: [docs/plans/2026-12-10-fase1-identity.md](plans/2026-12-10-fase1-identity.md) e [docs/plans/2026-12-10-fase1-email-verification.md](plans/2026-12-10-fase1-email-verification.md). Decisões: [ADR-0005](adr/0005-identity-sessoes-e-senha.md).

### 2.3. Implementado nesta sessão 4 (F1.4 `professionals` + F1.5 `patients`)

**F1.4 (M02)** — migrações `0008`/`0009`; domínio (fuso IANA D-14, nome/registro/situação); casos de uso (`CreateProfessional`/`GetProfessional` + `assertProfessionalActive`/`UpdateOwnProfessional` otimista); repositório PG; `GET/PATCH /v1/professionals/me`; **porta `TenantDirectory`** preenche `Actor.professionalId` (P-07 fechado); seed idempotente com **senha inicial forçando troca** (`POST /v1/auth/password/initial-change`); `IdentityModule @Global`. Detalhes: [plano F1.4](plans/2026-12-10-fase1-professionals.md).

**F1.5 (M03)** — migração `0010` (schema `patients`, `UNIQUE (professional_id, lower(email))`); cadastro pela psicóloga (linha offline, `user_id` NULL) OU autocadastro no único tenant ativo (>1 ativo → 409) **com claim de linha offline** (D-F1.5-6); `GET /v1/patients` (busca por nome/e-mail), `GET/PATCH /v1/patients/:id`, `GET /v1/patients/me`, deactivate/reactivate (404 neutro anti-IDOR; sem exclusão física); **CPF cifrado por campo** (AES-256-GCM, `FIELD_ENC_KEY`) **com índice cego** (HMAC-SHA256 normalizado) — API só devolve máscara; eventos `PatientRegistered/Deactivated/Reactivated.v1` sem PII; `ProfessionalsModule @Global`. `InvitePatient` fica para a F1.7 (template de convite). Detalhes e decisões: [plano F1.5](plans/2026-12-10-fase1-patients.md).

**F1.6 (M04)** — migração `0011` (schema `catalog`, CHECKs das invariantes no banco); `PackageTemplate` com invariants (sessões/duração/validade > 0, valor ≥ 0 em centavos); **`PackageTerms` VO imutável** (snapshot com `templateVersion` consumido pelo M05); CRUD pela psicóloga (`POST/PATCH /v1/packages`, activate/deactivate) com bloqueio otimista (422); evento único `PackageTemplateChanged.v1` com `change` discriminado; visibilidade: paciente só vê ATIVOS do único tenant ativo e não lê termos de inativo (404); **seed dos modelos demo Essencial/Completo** (idempotente, editáveis); vazamento entre tenants 404 neutro. Detalhes: [plano F1.6](plans/2026-12-10-fase1-catalog.md).

### 2.4. Não iniciado (dependências em ordem)

1. `packages/contracts` e `packages/ui` + shells `web-patient`/`web-admin` (M15/M16).

## 3. Tarefas (kanban)

### Concluídas nesta sessão (2026-12-10)

- [x] Diagnóstico completo do material existente (código, docs, ADRs, histórico git).
- [x] Validação real da Fase 0 (instalação, testes, build, migrações, API, walking skeleton, idempotência).
- [x] Fix `pnpm-workspace.yaml`: `allowBuilds: esbuild` — sem isso, `pnpm install --frozen-lockfile` falha com `ERR_PNPM_IGNORED_BUILDS` no pnpm 12 (derrubaria CI e Dockerfile).
- [x] Investigação de suspeita de corrupção no `ci.yml` (`branches: ain]`): **descartada** — artefato de exibição de terminal (a sequência `[m` é interpretada como código ANSI); os bytes reais estão corretos (`branches: [main]`, verificado por hexdump no zip e nos blobs git).
- [x] Criação desta estrutura documental de continuidade + plano F1.1 + ADR-0005.
- [x] F1.1: módulo `identity` completo — registro, login, sessões opacas com rotação de refresh, logout, recuperação de senha (primeiro fluxo real de e-mail), troca de senha, bloqueio progressivo, `AuthGuard`/`RequireRole`, eventos; 80 testes verdes.
- [x] Remoção do `walking-skeleton` (código + migração `0005` DROP SCHEMA + rota + wiring), com os testes genéricos do composition root preservados em `src/__tests__/api.int.test.ts`.

### Concluídas na sessão 2 (2026-12-10)

- [x] Mudança do modelo de entrega: zip → sandbox executando + GitHub privado (plano `docs/plans/2026-12-10-entrega-sandbox-github.md`).
- [x] Estrutura achatada `psicomanager/psicomanager` → `psicomanager` (diretório renomeado para `serena` na sessão 3); scripts de ambiente do workspace (`pnpm.sh`, `quality-pipeline.sh`, `run-api.sh`).
- [x] Correção do carregamento de `apps/api/.env` (`--env-file-if-exists` em `dev`/`migrate`; `engines.node >= 22.9.0`).
- [x] Índice HTML em `GET /` + teste de integração (necessário ao painel de preview do sandbox).
- [x] Reset do banco dev (checksum de rascunho pré-commit da sessão 1 — ver P-08) e revalidação das migrações do zero.
- [x] Pipeline completo no sandbox: format/lint/typecheck/arch/**81 testes**/build, tudo verde.
- [x] Smoke test HTTP real na porta 3000 (auth completa + outbox + notificação + shutdown gracioso ~500ms).
- [x] Auditoria de segredos no histórico git (limpo) e runbook do GitHub privado.

### Concluídas na sessão 2, parte 2 (2026-12-10, após recycle do sandbox)

- [x] **Recuperação do incidente P-11**: `.git` restaurado de `download/psicomanager.bundle` (nome da época; hoje `serena.bundle`), arquivos sincronizados, `node_modules` reinstalada, PostgreSQL recuperado (dirs internos vazios recriados), pipeline 100% verde novamente.
- [x] Fix `scripts/setup-postgres.sh`: `PGPORT` agora exportada (o bloco node usava a porta errada quando a var não vinha do ambiente).
- [x] Fix `scripts/pnpm.sh`: shim auto-corretivo (cache do corepack em `~/.cache` não sobrevive a recycles).
- [x] **Interface de envio para GitHub privado na página de status** (pedido do usuário): `POST /sandbox/github/push` + `GET /sandbox/github/status`, seção no `GET /` registrada apenas com `SANDBOX_TOOLS_ENABLED=true`; credencial 100% efêmera (ver ADR de segurança no runbook) — commit `99205f9`.
- [x] Auditoria forense de não-exposição da credencial (workspace, logs, `.git/config`, `/tmp`, `cmdline` de processos): zero ocorrências.
- [x] `scripts/refresh-bundle.sh`: backup do histórico em `download/serena.bundle` após cada marco (mitigação direta do P-11).

### Concluídas na sessão 3 (2026-12-10)

- [x] **Renomeio do projeto: PsicoManager → Serena** (decisão do usuário — o nome anterior já existia como produto): pacotes npm (`serena`, `@serena/api`), cookies de sessão (`serena_access`/`serena_refresh`), branding (página de status, logger, e-mails), denylist de senha trivial, CI (serviço PG, imagem, CODEOWNERS), docker-compose/initdb, scripts do workspace, diretório do repo e PostgreSQL embutido (role `serena`, bancos `serena`/`serena_test` recriados e remigrados) — escopo e exceções deliberadas em [`docs/plans/2026-12-10-renomeio-serena.md`](plans/2026-12-10-renomeio-serena.md).
- [x] Auditoria pós-renomeio (`rg -i --hidden`): nome antigo apenas em referências históricas e no nome do arquivo do plano-fonte do cliente.
- [x] Pipeline completo verde + smoke test real (register 201 → login 200 → cookies novos no ar).
- [x] **Modelo de execução periódica do plano** agendado (cron do agente a cada 8h — 3 ciclos/dia, limite da plataforma; ver changelog) — continuidade independente de sessões manuais.

### Concluídas na sessão 3, parte 2 (2026-12-10)

- [x] **Ajuste do agendamento a pedido do usuário: 8h → 30 min** (teto da plataforma de ~3 disparos/dia mantém; ver changelog).
- [x] **Recuperação do incidente P-12** (2º recycle do sandbox): restauração integral do repo via `serena.bundle`, PG via recriação de dirs + WAL replay, `node_modules`, `apps/api/.env` e `refresh-bundle.sh` recriados — pipeline 95 testes verde + smoke HTTP real + ferramentas sandbox GitHub operacionais.

### Concluídas na sessão 3, parte 3 (2026-12-10)

- [x] **F1.2 — verificação de e-mail no cadastro (D-10)**: migração `0006`, `POST /v1/auth/email/verify` + `.../resend` (neutro, cooldown 2 min), e-mail automático na transação do cadastro, `emailVerifiedAt` no `/me`, template `identity.email-verification`, handler `OnEmailVerificationRequested` — 9 testes novos (104 total); escopo e decisões em [`docs/plans/2026-12-10-fase1-email-verification.md`](plans/2026-12-10-fase1-email-verification.md).

### Concluídas na sessão 4 (2026-12-10, ciclo cron)

- [x] **Correção do agendamento a pedido do usuário (30 min, não 8 h)** — job `Serena — continuação do plano de desenvolvimento` (id 569502) confirmado com expressão `0 */30 * * * ?` (fuso America/Sao_Paulo; teto da plataforma de ~3 disparos/dia continua).
- [x] **F1.3 — 2FA TOTP (D-10)**: migração `0007` (`totp_secret_enc`/`totp_enabled_at` em `users` + `two_fa_recovery_codes` + `two_fa_challenges`); RFC 6238 puro no domínio com vetores do RFC; login em duas etapas (`twoFactorRequired` + `challengeToken` uso único TTL 5 min); secret cifrado AES-256-GCM com `TOTP_ENC_KEY` de config; 10 códigos de recuperação (`XXXX-XXXX`, hash, uso único); setup/activate/challenge/disable/recovery-codes; `/me` expõe `twoFactorEnabled`; reset de senha não desativa o 2FA; `redact` no logger — 12 testes de integração + 32 unitários novos (148 total); escopo, decisões e achados em [`docs/plans/2026-12-10-fase1-totp-2fa.md`](plans/2026-12-10-fase1-totp-2fa.md); ADR-0005 §11.
- [x] Smoke real do fluxo 2FA completo na 3000 (register → setup → activate → login em duas etapas → challenge → `/me` → disable → sessão direta) — zero vazamentos de secret em logs.

### Concluídas na sessão 4 (2026-12-10, ciclo cron)

- [x] **F1.4 — módulo `professionals` (M02)**: migrações `0008`/`0009`; entidade `Professional` (nome de exibição, registro opcional, fuso IANA D-14 default `America/Sao_Paulo`, situação, version otimista); casos de uso `CreateProfessional` (evento `ProfessionalCreated.v1` no outbox), `GetProfessional` + `assertProfessionalActive` (códigos estáveis), `UpdateOwnProfessional` (evento `ProfessionalTimezoneChanged.v1`, conflito 409); repositório PG; `GET/PATCH /v1/professionals/me` (superfície anti-IDOR por construção, `RequireRole('PROFESSIONAL')`); porta estrutural `TenantDirectory` liga identity↔professionals no composition root e **fecha o P-07** (`Actor.professionalId` preenchido e exposto no `/me`); `IdentityModule` `@Global` (D-F1.4-13); adapters das portas self-contained sobre `TOKENS.DATABASE` — escopo, decisões e achados em [`docs/plans/2026-12-10-fase1-professionals.md`](plans/2026-12-10-fase1-professionals.md).
- [x] **Seed idempotente da profissional** (`pnpm --filter @serena/api seed`, também no `run-api.sh`): monta os componentes reais do shared-kernel e chama os use cases do módulo (zero duplicação); senha inicial gerada, impressa UMA vez no stdout e com **troca obrigatória no primeiro login** — `identity.users.must_change_password` + `POST /v1/auth/password/initial-change` (token opaco, uso único, TTL 15 min, hash no banco; nenhuma sessão antes da troca; ordem senha→troca→2FA, D-F1.4-7).
- [x] Testes: **169 no total** (9 unitários de domínio + 12 de integração: seed idempotente, evento no outbox, forced change completo, autorização 401/403, `Actor.professionalId`, PATCH/fuso/evento/409, isolamento de tenant); `kit.reset` trunca `professionals`; migrações no banco dev; pipeline completo verde; smoke real na 3000 com auditoria de não-exposição da senha inicial (logs/.env limpos).

### Concluídas na sessão 4, ciclo 3 (F1.5 — patients M03)

- [x] **F1.5 — módulo `patients` (M03)**: migração `0010`; cadastro pela psicóloga (linha offline) OU autocadastro no único tenant ativo com **claim de linha offline** (D-F1.5-6); busca/listagem por tenant (`GET /v1/patients?q=`, `total`), `GET/PATCH /v1/patients/:id` com 404 neutro anti-IDOR (paciente A nunca vê B — teste crítico do M03), `GET /v1/patients/me`, `deactivate`/`reactivate` idempotentes com bloqueio otimista e **sem exclusão física**; **CPF cifrado por campo** (AES-256-GCM com `FIELD_ENC_KEY` dedicada) + **índice cego** (HMAC-SHA256, normalizado por dígitos) — o valor em claro não existe no banco (`bytea`) nem na API (só máscara `***.***.***-35`); eventos `PatientRegistered/Deactivated/Reactivated.v1` SEM PII; `ProfessionalsModule @Global` + `listActiveIds` (D-F1.5-10/11); `kit.reset` trunca `patients`; config/env/runbook do `FIELD_ENC_KEY` no `run-api.sh` — escopo e decisões em [`docs/plans/2026-12-10-fase1-patients.md`](plans/2026-12-10-fase1-patients.md).
- [x] Testes: **286 no total** (93 unit + 193 int; +24 sobre a F1.4: CPF mod-11, FieldCipher round-trip/tamper/nonce/blind, duplicidade por tenant, mesmo e-mail em outro tenant OK, claim, vazamento 404 neutro, desativação preserva histórico, edição pelo dono, 401/403).
- [x] Smoke real na 3000: psicóloga cria paciente com CPF (mascarado) → duplicidade 409 → busca → desativa/reativa → autocadastro com claim do mesmo patientId → `/me` vinculado — e auditoria: `cpf_enc` bytea 39B no banco, CPF completo zero ocorrências na API.

### Concluídas na sessão 4, ciclo 4 (F1.6 — catalog M04)

- [x] **F1.6 — módulo `catalog` (M04)**: migração `0011`; `PackageTemplate` + invariantes no domínio e no banco; `PackageTerms` imutável (snapshot p/ M05); CRUD completo pela psicóloga com version otimista; evento `PackageTemplateChanged.v1` (created/updated/activated/deactivated); catálogo do paciente só com ATIVOS; **seed demo Essencial/Completo idempotente**; anti-IDOR (404 neutro cross-tenant); achado: `@Inject` explícito obrigatório (ADR-0001 §3) — o teste de vazamento pegou um 500 de DI implícito — escopo/decisões em [`docs/plans/2026-12-10-fase1-catalog.md`](plans/2026-12-10-fase1-catalog.md).
- [x] Testes: **305 no total** (100 unit + 205 int; +19 sobre a F1.5).
- [x] Smoke real na 3000: catálogo pro (Essencial/Completo do seed) → create via API → paciente vê só ativos → inativar some da lista do paciente e `terms` vira 404.

### Concluídas na sessão 5 (2026-12-10 — interfaces ConexãoBem + testes de UI)

- [x] **F1.7 (núcleo) — pacotes web + testes de UI**, por instrução direta do usuário (imagem de referência "Interface ConexãoBem para Saúde Mental"):
  - `packages/contracts` — schemas Zod espelhando os controllers + `apiFetch` (problem+json) + fixtures das Fases 2–6 (única fonte de dado fake).
  - `packages/ui` — design system ConexãoBem (tokens Tailwind v4 `@theme`, lótus, Button/Input/Field/Card/Badge/Tabs/Dialog/Avatar/Progress/Alert/EmptyState; Radix só em Dialog/Tabs).
  - `apps/web-patient` (M15, `/app`, mobile-first): login (3 desfechos reais: sessão/2FA/troca forçada), cadastro, verificação de e-mail, recuperação de senha, onboarding de paciente, home (saldo/agendar/próximos/atalhos), agendar (calendário+horários), confirmação, histórico (tabs), pacotes, perfil (troca de senha + 2FA com QR e códigos de recuperação).
  - `apps/web-admin` (M16, `/admin`, desktop): login com **troca de senha inicial obrigatória do seed (F1.4)**, agenda Dia/Semana/Mês (fixture), pacientes (lista/busca/cadastro/detalhe/ativar-desativar — REAIS), pacotes (CRUD real F1.6), pagamentos (empty-state honesto), relatórios (KPIs + gráfico SVG), notificações (feed), configurações (perfil real + 2FA).
  - `apps/e2e` — **testes de UI Playwright** (13 specs) contra API real + PG real (porta 3100, banco `serena_test` resetado a cada run): landing, portal (cadastro/login/2FA-fallback/onboarding/navegação/logout) e painel (troca forçada → agenda → CRUD real → deep-links). Pipeline ganha etapas `build:web` e `test:ui`; CI idem (com `playwright install chromium`).
  - API: `platform/http/spa.middleware.ts` serve os `dist` em `/app` e `/admin` com fallback SPA (D-W-3 — a porta 3000 é a única exposta); landing `GET /` ganhou os cartões de acesso às duas áreas (interface GitHub intacta).
- [x] Recuperação P-12 (3º recycle): `.git` restaurado do `serena.bundle` (HEAD `80001fc`), PG recuperado (dirs internos + porta 54329), banco `serena_test` corrompido recriado (catálogo `cache lookup failed` — P-13).
- [x] Demo no preview: `scripts/demo-seed.mjs` (fora do repo) popula profissional `psicologa@serena.local` + 3 pacientes + conta demo do paciente.

### Concluídas na sessão 6 (2026-12-10 — restauração do sandbox + plano Fase 2)

- [x] **Restauração do sandbox** (4º recycle — P-15): PG parado com `postmaster.pid` obsoleto, `PGDATA` com permissões ≠ 0700 e `.env` sem `SANDBOX_TOOLS_ENABLED`/`SANDBOX_REPO_PATH`. Reparo manual + reinício por WAL replay — bancos `serena`/`serena_test` intactos ("nada a migrar"; seed idempotente sem ação). Landing `GET /` com o formulário **Enviar para o GitHub**, `/app` e `/admin` de volta no ar na 3000.
- [x] Mitigações auto-curativas: `setup-postgres.sh` agora repara pid/permissões/dirs de runtime antes de qualquer start; `run-api.sh` repõe as chaves do sandbox no `.env` se um recycle as perder.
- [x] **Plano da Fase 2 aprovado** (`docs/plans/2026-12-10-fase2-payments.md`): ordem M06 payments → M07 credits → M05 purchases → notifications → web/E2E; **D-03** (lotes + carência), **D-04** (estorno sem saldo negativo) e **D-13** (expiração de compra pendente em 7 dias) resolvidas adotando a recomendação do plano de desenvolvimento (§18).

### Concluídas na sessão 7 (2026-12-10 — evidência de UI para o usuário)

- [x] **Sessão de captura de tela** (`scripts/capture-ui.mjs`, fora do repo): 15 telas reais no `download/ui/` — portal do paciente (mobile 390x844@2x: entrar, home, agendar com dia+horário selecionados, histórico, pacotes, perfil) e painel da psicóloga (desktop 1440x900: entrar, agenda, pacientes, detalhe real, pacotes, pagamentos, relatórios, notificações, configurações). Credenciais de demonstração verificadas no banco (sobreviveram ao WAL replay do P-15).
- [x] **QA visual triplo**: checagem programática anti-blank (PIL) + geometria de DOM ao vivo (barra inferior fixa nunca cobre o último card — 55px de folga; padrão P-14) + inspeção VLM. Falsos positivos do VLM em estáticas refutados pelo fonte: botão "Confirmar agendamento" é `disabled` sem seleção (linha 143 de schedule.tsx) e horários renderizam após escolher o dia (linha 106). O corte de card no modo fullPage é artefato de captura (elemento fixed pintado no fim do documento) — capturas mobile agora usam viewport real do topo.

### Concluídas na sessão 8 (2026-12-10 — sessão caía no preview embutido)

- [x] **Bug do login instantâneo** (relato do usuário: "loga e volta para a tela de login instantaneamente"): o painel de preview renderiza a aplicação num iframe (contexto third-party); o navegador não anexa cookies `SameSite=Lax` nesse contexto, o `/me` do `loadSession` dava 401, o `refresh` também, e a guarda redirecionava ao login. Correção (commit `27bbdbd`): `serena_access`/`serena_refresh` agora `HttpOnly` + `SameSite=None; Secure` **sempre**; a config `COOKIE_SECURE` foi removida (12 arquivos, edição mecânica) — ADR-0005 §2 reescrita com a análise de CSRF (API exclusivamente JSON; form cross-site não envia `content-type: application/json`).
- [x] **Regressão E2E** `apps/e2e/tests/embed.spec.ts`: página em `localhost:3210` com iframe da app em `127.0.0.1:3100` (cross-site de propósito) — login dentro do frame + recarga completa do documento; 14/14 em test:ui. Pipeline 100% verde (205 int + 14 UI). Ao vivo no :3000: `Set-Cookie: … HttpOnly; Secure; SameSite=None` confirmado por curl.

### Concluídas na sessão 9 (2026-12-10 — Fase 2 completa: aquisição, pagamento e créditos)

- [x] **F2.1 payments (M06, migração 0012)**: ciclo de vida do pagamento com provider MANUAL — máquina de estados PENDING→CONFIRMED|REJECTED|CANCELLED, CONFIRMED→REFUNDED; UPDATE condicional (a 2ª confirmação concorrente é no-op sem evento); cobrança única por compra (UNIQUE reference); anti-IDOR 404 neutro; eventos PaymentChanged.v1 no outbox. 6 unit + 7 int (race real com 8 confirmações paraleis → exatamente 1 evento).
- [x] **F2.2 credits (M07, migração 0013)**: lotes com validade própria (D-03) + ledger append-only revogado por TRIGGER no banco; conservação `available+reserved+consumed+expired = total` como CHECK atômico; idempotency_key UNIQUE (grant:<purchase_id>); job credits.expire-due (FOR UPDATE SKIP LOCKED, 2× = no-op); GET /v1/credits/me + histórico + ajuste manual (aditivo). 6 unit + 6 int — conservação, append-only e corrida de 6 grants provados no banco.
- [x] **F2.3 purchases (M05, migrações 0014/0015/0016)**: snapshot imutável de termos (aceite por templateVersion — 409 TERMS_CHANGED se o modelo mudou); RequestPurchase com compra+pagamento na MESMA transação; handler OnPaymentChanged ativa (validade = confirmação + validityDays) e concede créditos com dupla idempotência (processed_events + grant key + UPDATE condicional); HandleRefund D-04 (REVERSE só dos disponíveis — nunca negativo); job D-13 expire-due (expira pendente + cancela pagamento; corrida com confirmação resolvida por UPDATE condicional) + warn-due-soon (aviso prévio UMA vez, expiry_warned_at). 5 unit + 8 int (race 8 confirmações → 1 ativação; snapshot sobrevive à edição do modelo; backdate D-13).
- [x] **F2.4 notifications**: templates neutros de pagamento (instructions, confirmed CONSOLIDADO na ativação, pending-expiry-warning, expired) com BRL/datas pt-BR; porta estrutural PatientContactDirectory (patientId → e-mail) no composition root; 4 handlers com dedupeKey por compra. 5 unit + 2 int de ponta a ponta (e-mails capturados no canal em memória).
- [x] **F2.5 web**: /admin/pagamentos real (filtro por situação, confirmar/rejeitar com motivo/estornar); /app Meus pacotes com saldo REAL, aceite explícito dos termos por pacote, confirmação do pedido com instruções e Meus pedidos; /app Início com saldo real (fim das fixtures de saldo). E2E purchase-flow.spec: ponta a ponta paciente → admin → paciente (saldo 4 + Ativo). 15 specs UI.
- [x] **Métricas da fase**: 5 commits (um por módulo, pipeline 100% verde antes de cada); 250 testes (45 novos) + 15 E2E; migrações 0012–0016; 182 módulos no arch; dev migrado e API no ar com o fluxo completo.
- Bugs corrigidos no caminho: INSERT de pagamento com placeholder faltando (bind 12×11); relógio fixo da API ancorado no agora real (guard de sessão consulta now() do banco); RETURNING ambíguo em CTE e quantidade movida lida do snapshot; CHECK total>0 barrava lote totalmente estornado (relaxado em 0015 — migrações aplicadas são imutáveis); handlers cross-módulo montados no purchases sobre tokens globais (padrão composition root).

### Pendentes (ordenadas por prioridade/dependência)

- [ ] **Push inicial para o GitHub privado** — via interface no preview (usuário cola URL + PAT; a chave não passa pelo chat). Repo vazio com **nome `serena`** + PAT fine-grained (Contents: write) — ver runbook.
- [ ] **F1.7 (restos)** — export OpenAPI e InvitePatient **entregues na sessão 10**; resta trocar fixtures por dados reais conforme as Fases 2–6 forem construídas (agenda ainda é fixture — Fase 3).
- [ ] Dívidas menores: teste de migração incremental (hoje só "do zero" no global-setup; a F1.1 validou incremental manualmente no banco dev); rate limit por IP (hoje só por conta); limpeza/retenção de `outbox`/`processed_events` (Fase 6); `problem-details` traduz mensagens cruas de HttpException do Nest (menor); contador de último T do TOTP anti-replay de janela (Fase 6, se necessário); code-splitting dos bundles das SPAs (chunks > 500 kB, só warning).

## 4. Problemas identificados / fragilidades

| #    | Problema                                                                                                                                                                                                                                                                                                                                                                                           | Gravidade | Estado                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P-01 | `pnpm install --frozen-lockfile` falhava com pnpm 12 (`ERR_PNPM_IGNORED_BUILDS`, esbuild) — afetaria CI e Dockerfile                                                                                                                                                                                                                                                                               | Alta      | **Corrigido** (`allowBuilds`)                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| P-02 | Suspeita de byte ESC no `ci.yml`                                                                                                                                                                                                                                                                                                                                                                   | —         | **Investigado e descartado** (artefato de exibição; bytes corretos)                                                                                                                                                                                                                                                                                                                                                                                            |
| P-03 | Sem ambiente staging/deploy (exigia infra de hospedagem)                                                                                                                                                                                                                                                                                                                                           | Média     | Pendente (Fase 6 / decisão de hospedagem)                                                                                                                                                                                                                                                                                                                                                                                                                      |
| P-04 | Papéis de banco `migrator_role`/`app_role` não existem                                                                                                                                                                                                                                                                                                                                             | Baixa     | Planejado para Fase 2 (ledger imutável)                                                                                                                                                                                                                                                                                                                                                                                                                        |
| P-05 | Tokens de recuperação transitam no payload do evento/outbox e da notificação (necessário para o e-mail)                                                                                                                                                                                                                                                                                            | Média     | Mitigado: expiração 60 min, uso único, hash no banco; retenção/limpeza do outbox na Fase 6 (registrado no ADR-0005)                                                                                                                                                                                                                                                                                                                                            |
| P-06 | Bloqueio de conta é por conta (não por IP) — ataque distribuído em muitas contas não é mitigado                                                                                                                                                                                                                                                                                                    | Média     | Registrado; rate limit por IP no platform (proxy/limiter) na Fase 6                                                                                                                                                                                                                                                                                                                                                                                            |
| P-07 | `Actor.professionalId` ficou `string \| null` até M02 existir                                                                                                                                                                                                                                                                                                                                      | Baixa     | **Fechado na F1.4**: porta `TenantDirectory` no composition root preenche o campo; `/me` expõe o tenant                                                                                                                                                                                                                                                                                                                                                        |
| P-08 | `apps/api/.env` era documentado ("copie de .env.example") mas **nada o carregava**; README exigia `export` manual como contorno; o banco dev da sessão 1 guardou checksum de migração rascunho (0005) aplicada antes da formatação final                                                                                                                                                           | Média     | **Corrigido** na sessão 2: `--env-file-if-exists` em `dev`/`migrate` + `engines >= 22.9.0`; banco dev resetado e remigrado. Lição: nunca aplicar migração rascunho no banco dev antes do commit final                                                                                                                                                                                                                                                          |
| P-09 | `tsx watch` em restart segura a porta 3000 por até ~5s (force-kill) e perde o stdout do filho moribundo (logs de e-mail "somem" durante a janela de sobreposição)                                                                                                                                                                                                                                  | Baixa     | Só afeta desenvolvimento; `run-api.sh` reinicia limpo. Shutdown por SIGTERM do processo real medido em ~500ms (produção ok). Registrado como observação de ambiente                                                                                                                                                                                                                                                                                            |
| P-10 | Sandbox injeta `DATABASE_URL` próprio (SQLite do template) no ambiente, que vence `--env-file`                                                                                                                                                                                                                                                                                                     | Baixa     | Mitigado: `run-api.sh` exporta a URL do PG embutido explicitamente                                                                                                                                                                                                                                                                                                                                                                                             |
| P-11 | **Recycle do sandbox perdeu arquivos** (2026-12-10 ~04:37): `.git` interno, parte dos fontes, `node_modules`, `~/.cache`, dirs vazios do PG e `apps/api/.env`; a sincronização de restauração completou após a primeira inspeção (arquivos "voltaram" sozinhos minutos depois)                                                                                                                     | Alta      | **Recuperado sem perdas** via `psicomanager.bundle` (nome da época) + reinstalação + recriação de dirs/env. Mitigações: `scripts/refresh-bundle.sh` após cada marco; push para GitHub (definitivo); scripts de ambiente auto-corretivos                                                                                                                                                                                                                        |
| P-12 | **Recycle do sandbox (2º, 2026-12-10 ~05:30) reverteu a árvore de trabalho ao estado pré-renomeio**: diretório voltou a `psicomanager/` sem `.git` e sem `node_modules`; o diretório `serena/` (pós-rename, commit `0af8f2e`), `scripts/refresh-bundle.sh` e os dirs vazios do PGDATA desapareceram de novo                                                                                        | Alta      | **Recuperado sem perdas** via `download/serena.bundle` (histórico completo com o renomeio; árvore antiga era exatamente `fdd9b27`, nada único foi perdido); PGDATA recuperado com dirs internos recriados + WAL replay — bancos `serena`/`serena_test` e migrações intactos da sessão 3; `refresh-bundle.sh` recriado (agora com `HEAD` explícito no bundle) e `apps/api/.env` recriado. Lição: o bundle pós-marco é a linha de vida — atualizar a cada commit |
| P-13 | **3º recycle (2026-12-10 ~08:20)**: `.git` sumiu de novo e o catálogo do banco `serena_test` corrompeu (`cache lookup failed for relation` no global-setup — DROP SCHEMA nem rodava)                                                                                                                                                                                                               | Alta      | **Recuperado**: clone do `serena.bundle` (HEAD `80001fc` com F1.2–F1.6 — nada perdido), `DROP DATABASE serena_test` + recreate resolveu a corrupção de catálogo; PG renomeado de volta à porta 54329. O `e2e-server.mjs` agora derruba TODOS os schemas por módulo (não só `public`) e limpa órfãos da porta 3100 no boot                                                                                                                                      |
| P-14 | Classes Tailwind usadas só em `packages/ui` não eram geradas — `@source "../../../../packages/ui/src"` apontava 1 nível acima do repo (fora); sintoma: inputs sem padding (ícone sobre o texto), descoberto na inspeção visual com VLM, não pelos testes E2E                                                                                                                                       | Média     | **Corrigido** (`../../../packages/ui/src` nos dois apps + verificação geométrica no DOM: padding 44px, ícone termina em 32px). Lição: teste de UI funcional não cobre estilo — inspeção visual periódica vale ouro                                                                                                                                                                                                                                             |
| P-15 | **4º recycle (2026-12-10, sessão 6)**: PG parado com `postmaster.pid` obsoleto + `PGDATA` com permissões != 0700 (`FATAL: data directory has invalid permissions`); `apps/api/.env` perdeu `SANDBOX_TOOLS_ENABLED`/`SANDBOX_REPO_PATH` (landing sem o formulário de push); permissões de todos os arquivos do repo reescritas com bit executável (ruído `old mode 100644 -> 100755` no git status) | Alta      | **Recuperado**: pid removido + `chmod 700` + dirs de runtime recriados; PG voltou por WAL replay com bancos intactos; `.env` repovoado; `git config core.filemode false` no clone local (worktree íntegra — diff vazio, só filemode). Mitigações embutidas: reparo pré-start no `setup-postgres.sh` e chaves sandbox auto-curativas no `run-api.sh`; `/sandbox/github/*` continua coberto por teste                                                            |

### 2026-12-10 — Sessão 7 (evidência de UI para o usuário)

- Usuário: "Até agora não vi 1 interface gráfica do projeto, apenas a landingpage. Como vou saber se você está fazendo corretamente?" As SPAs /app e /admin existiam (F1.7, 13 testes de UI), mas o usuário não tinha como vê-las — respondido com evidência: 15 capturas reais em `download/ui/`, instruções de acesso ao preview (paths + credenciais demo `psicologa@serena.local` / `maria@conexao.bem`), e a separação honesta do que é real (login, 2FA, pacientes, catálogo) versus fixtures declaradas (saldo/agenda até a Fase 2-3).
- Processo de QA das capturas: anti-blank programático; geometria DOM (nav fixa vs. último card — 55px de folga); VLM como conselho, fonte como árbitro (3 falsos positivos do VLM refutados: fullPage pintando fixed no fim, botão habilitado sem seleção — é disabled, linha 143; horários ausentes — aparecem após selecionar o dia, linha 106).
- `scripts/capture-ui.mjs` e `scripts/check-bottom-nav.mjs` ficam fora do repo (ferramentas de sandbox, como demo-seed.mjs).

### 2026-12-10 — Sessão 8 (fix do cookie no preview embutido)

- Relato: "tentei logar, assim que loga volta para tela de login instantaneamente". Diagnóstico: cookies `SameSite=Lax` não são anexados em contexto third-party (iframe do preview) — `loadSession` (auth.tsx) faz `/me` → 401 → `refresh` → 401 → `user=null` → `RequireAuth` redireciona. Os 13 testes de UI não pegaram porque navegam direto à origem (first-party). Corrigido na política de cookies (None; Secure sempre, COOKIE_SECURE removida); ADR-0005 §2 atualizada; regressão coberta por embed.spec.ts (iframe cross-site + recarga completa). Pipeline verde, commit `27bbdbd`, verificação ao vivo por curl.
- Ressalva honesta registrada: navegadores que bloqueiam cookies third-party integralmente (Safari/ITP) podem ainda exigir abrir o preview em aba própria — com None; Secure o Chrome padrão funciona embutido.

## 5. Registro de alterações (changelog de sessões)

### 2026-12-11 — Sessão de continuidade 10 (F1.7 completo + ambiente)

- Ambiente no início do ciclo: processos mortos (normal entre ciclos — API e PG parados). `run-api.sh` auto-curou tudo ("nada a migrar", seed intacto) — **sem recycle, sem perda** (a suspeita de corrupção `branches: ain]` no ci.yml era artefato de exibição ANSI comendo `[m` — mesmo caso do P-02, confirmado são por `od -c`).
- **InvitePatient (D-F1.5-12, commit `70f3a34`)**: `PatientRegistered.v1` com `hasUser=false` → `OnPatientRegistered` → e-mail neutro `patients.invite` com link `appBaseUrl/criar-conta`; o texto pede o MESMO e-mail (o claim conecta conta↔perfil); dedupe por paciente; autocadastro/claim não convida. 5 unit + 1 int (e-mail capturado no canal em memória; claim posterior não duplica).
- **Export OpenAPI (commit `e5fca2c`)**: `apps/api/openapi.json` (3.1; 46 operações, 55 esquemas) gerado por `pnpm --filter @serena/api export:openapi`; componentes derivados dos contratos Zod via `z.toJSONSchema`; paths espelhando os controllers. `openapi:check` (raiz) regenera + `git diff --exit-code` — pipeline e CI ganham a etapa (drift de contrato sem commit falha). `@serena/contracts` declarada como dependência da API; gerador é determinístico (duas gerações idênticas).
- Pipeline 100% verde (10 etapas, agora com openapi:check): 127 unit + 256 int + 15 E2E.

### 2026-12-10 — Sessão de continuidade 9 (Fase 2 completa)

- **Fluxo §9.1 ponta a ponta**: compra com snapshot de termos → pagamento manual → confirmação da psicóloga → ativação idempotente + concessão de créditos (lotes com validade D-03) → e-mails neutros de pagamento → estorno D-04 com REVERSE e expiração D-13 com aviso prévio.
- Novos módulos: `payments` (M06), `credits` (M07), `purchases` (M05) — schemas próprios (migrações 0012–0016), events PaymentChanged/PurchaseRequested/PurchaseActivated/PurchaseClosed/PurchaseRefunded/PurchaseExpired/PurchasePendingExpiryWarning/CreditsGranted/CreditsExpired/CreditsRevoked.
- Novos endpoints: GET/POST /v1/payments/:id/{confirm,reject,cancel,refund}, GET /v1/payments; POST /v1/patients/me/purchases, GET /v1/patients/me/purchases, GET /v1/purchases(/:id); GET /v1/credits/me(/history), POST /v1/credits/manual-adjust.
- Web: /admin/pagamentos real e /app com saldo/compra/Meus pedidos reais; fixtures de saldo aposentadas.
- Testes: 250 (API) + 15 E2E — corridas reais (Promise.all) provando "exatamente uma concessão"; guardas de conservação e append-only provadas no banco; snapshot imutável sob edição do catálogo; job D-13 idempotente com backdate.
- Pipeline 100% verde em todos os 5 commits; dev migrado; API :3000 com o fluxo ao vivo.

### 2026-12-10 — Sessão 6 (restauração do sandbox + plano Fase 2)

- Instrução do usuário: fazer o push para o GitHub, mas o sandbox com a landing page tinha sumido; depois disso, iniciar a próxima fase.
- Diagnóstico do 4º recycle (P-15): worktree do git íntegra em `17079a0` (diff vazio — só ruído de filemode do sandbox; `core.filemode false` resolve o status), PG parado com pid obsoleto/permissões erradas, `.env` sem as chaves do sandbox. Restaurado por completo: PG (WAL replay, "nada a migrar"), API na 3000, landing com **Enviar para o GitHub**, `/app` e `/admin` 200.
- Push para o GitHub: interface pronta e verificada (`/sandbox/github/status` devolve branch/SHA/commits); aguardando ação do usuário (repo vazio `serena` + PAT fine-grained — runbook `github-privado.md`). Registrado como não bloqueante.
- Scripts auto-curativos (P-11..P-15 viraram rotina de 1 comando): `setup-postgres.sh` repara pid/permissões/dirs pré-start; `run-api.sh` repõe chaves do sandbox.
- Plano da Fase 2 escrito e aprovado; D-03/D-04/D-13 resolvidas pela recomendação do §18. Implementação começa no próximo ciclo (commit por módulo: payments -> credits -> purchases -> notifications -> web+E2E).

### 2026-12-10 — Sessão 5 (interfaces ConexãoBem + testes de UI)

**Gatilho:** instrução direta do usuário — "até agora não vi nada sobre a interface gráfica… enviei uma imagem… usar como referência… cadê os testes de UI?". Antecipou a metade "shells web" da F1.7 (regra do ciclo cron: instrução de usuário vence a ordem do kanban). Escopo e decisões em [`docs/plans/2026-12-10-fase1-web-shells.md`](plans/2026-12-10-fase1-web-shells.md).

**Entregue:** `packages/contracts` (Zod + fixtures) · `packages/ui` (design system ConexãoBem) · `apps/web-patient` (M15) · `apps/web-admin` (M16) · `apps/e2e` (Playwright) · middleware SPA na API (portas `/app` e `/admin`) · etapas `build:web`/`test:ui` no pipeline e no CI · landing com acesso às duas áreas. Fluxos reais onde o backend existe (auth/2FA/troca forçada/pacientes/catálogo/perfil); fixtures sinalizados com badge "Demonstração" onde o módulo é Fase 2–6.

**Validação:** pipeline completo verde — format · lint (raiz nova p/ web + api própria) · typecheck (7 pacotes) · 100 unit API + 6 contracts · arch (154 módulos, 0 violações) · 205 testes API · build + build:web · **13 testes de UI E2E** (API real em :3100, banco resetado por run). Inspeção visual das telas-chave contra a referência (VLM) — 2 defeitos encontrados e corrigidos (P-14 padding/`@source`; capitalização e respiro da agenda). Smoke real no preview 3000: login psicóloga (troca forçada) → 3 pacientes criados via UI/API → pacotes do seed visíveis → conta paciente demo com claim.

**Ambiente:** 3º recycle do sandbox no início da sessão (P-13) — `.git` restaurado do bundle, `serena_test` corrompido recriado, PG de volta na 54329. Credenciais de demonstração (NÃO são segredos; banco de demo): painel `psicologa@serena.local` / `ConexaoBem#Demo-Nova` · portal `maria@conexao.bem` / `Paciente#Demo-2026`.

### 2026-12-10 — Sessão 4, ciclo 4 (F1.6 — catalog M04)

- **F1.6 implementada** (M04, spec §4.1 + §8.3): ver kanban §3 e [`docs/plans/2026-12-10-fase1-catalog.md`](plans/2026-12-10-fase1-catalog.md).
- Testes: **305 no total** (100 unit + 205 int; +19 sobre a F1.5).
- Validação: pipeline completo verde; migração `0011` no banco dev; smoke real na 3000 (seed demo → create → visibilidade do paciente → inativar → terms 404).
- Achados: injeção SEM `@Inject` explícito falha silenciosamente como 500 (ADR-0001 §3) — capturado pelo teste de vazamento de tenant, não pelo typecheck.

### 2026-12-10 — Sessão 4, ciclo 3 (F1.5 — patients M03)

- **F1.5 implementada** (M03, spec §3 + §13.1): ver kanban §3 e [`docs/plans/2026-12-10-fase1-patients.md`](plans/2026-12-10-fase1-patients.md) para decisões (D-F1.5-1..12, incl. cifra por campo com índice cego e claim de autocadastro).
- Testes: **286 no total** (93 unit + 193 int; +24 sobre a F1.4).
- Validação: pipeline completo verde; migração `0010` no banco dev; smoke real na 3000 do fluxo completo (psicóloga cria → duplicidade 409 → busca → desativa/reativa → autocadastro claim → `/me` → 404 neutro cross-tenant) com auditoria de cifra (`cpf_enc` bytea, blind index 64 hex, CPF completo ausente da API e do banco).
- Achados: `@Global` em ambos os módulos de domínio eliminou as armadilhas de contexto DI do Nest para F1.5+; `blindIndex` normaliza dígitos internamente para estabilidade por formatação.

### 2026-12-10 — Sessão 4, ciclo 2 (F1.4 — professionals M02)

- **F1.4 implementada** (M02, spec §13 + D-14): o tenant do sistema nasce — ver kanban §3 para o detalhamento e [`docs/plans/2026-12-10-fase1-professionals.md`](plans/2026-12-10-fase1-professionals.md) para as decisões (D-F1.4-1..13, incl. seed com senha forçando troca e `IdentityModule @Global`).
- Testes: **169 no total** (+21 sobre a F1.3).
- Validação: pipeline completo verde; migrações `0008`/`0009` no banco dev; smoke real na 3000 do fluxo completo (seed → login com senha inicial → `passwordChangeRequired` → `initial-change` → sessão → `GET/PATCH /v1/professionals/me` → eventos `PUBLISHED` no outbox) e auditoria de não-exposição da senha inicial (logs/.env limpos).
- Achados: providers passados via opções de DynamicModule só resolvem tokens @Global no seu contexto — os adapters `TenantDirectory`/`UserDirectory` viraram self-contained sobre `TOKENS.DATABASE` usando os repositórios PG exportados pelos módulos (sem SQL cruzado no composition root); `top-level await` não compila no esbuild CJS (seed ganhou `main()`).

### 2026-12-10 — Sessão 4 (ciclo cron: F1.3 — 2FA TOTP)

- **F1.3 implementada** (D-10, ADR-0005 §11): 2FA TOTP para contas (alvo: a profissional) —
  RFC 6238 implementado no domínio (SHA-1, 6 dígitos, 30 s, janela ±1) e testado contra os
  **vetores oficiais do RFC**; login em duas etapas com `challengeToken` opaco (uso único,
  TTL 5 min, hash no banco); **secret cifrado em repouso** (AES-256-GCM, chave `TOTP_ENC_KEY`
  da config — nunca no banco nem no repo); **10 códigos de recuperação** (`XXXX-XXXX`, hash,
  uso único, exibidos uma vez) aceitos no mesmo campo `code`; desativação exige senha + código;
  **reset de senha não desativa o 2FA**; erro de código aciona o bloqueio progressivo existente;
  `redact` defensivo no logger (`secret`, `otpauthUrl`, `recoveryCodes`, `challengeToken`…).
  Endpoints: `POST /v1/auth/2fa/{setup,activate,challenge,disable,recovery-codes}`; `/me` expõe
  `twoFactorEnabled`. Migração `0007`. Escopo/decisões/achados:
  [`docs/plans/2026-12-10-fase1-totp-2fa.md`](plans/2026-12-10-fase1-totp-2fa.md).
- Testes: **148 no total** (32 unitários novos: RFC 6238/Base32/recovery/AES-GCM; 12 de
  integração novos: enrolment, duas etapas, uso único, expiração, recuperação, disable,
  reset×2FA, regeneração, erro/lock, substituição de secret).
- Validação: pipeline completo verde; migração `0007` no banco dev; smoke real na 3000 do fluxo
  completo — e auditoria do log: **zero ocorrências** de `otpauth`/`secret`/`recoveryCodes`/
  `challengeToken` (redact ativo, e-mails mascarados).
- Agendamento do cron do agente confirmado em **30 min** (`0 */30 * * * ?`) a pedido do usuário
  (o job de 8h já tinha sido substituído; o teto de ~3 disparos/dia da plataforma continua).
- Achados: porta `TotpSecretBox` vive em `application/ports` (arch test pegou o desvio);
  recovery code é 8 chars Base32 (`XXXX-XXXX`) e o hash normaliza internamente; o teste de
  integração apanhou um typo de mapeamento snake_case→camelCase que invalidava todo challenge
  — correção de 1 linha depois de bisect com sondas provisórias (removidas antes do commit).

### 2026-12-10 — Sessão 3, parte 3 (F1.2 — verificação de e-mail)

- **F1.2 implementada** (D-10): verificação de e-mail no cadastro — migração `0006` (`identity.email_verification_tokens`), token opaco 256 bits com SHA-256 no banco, uso único, TTL 24 h (`EMAIL_VERIFICATION_TTL_MIN`), envio automático **na transação do cadastro** (`EmailVerificationRequested.v1`), reenvio neutro com cooldown 2 min, `POST /v1/auth/email/verify` com códigos distintos para inválido/expirado, `emailVerifiedAt` exposto no `/me`, template neutro `identity.email-verification` com handler em `notifications`. **Verificação não bloqueia login** no MVP (decisão D-F1.2-4). Escopo, contrato e análise de segurança: [`docs/plans/2026-12-10-fase1-email-verification.md`](plans/2026-12-10-fase1-email-verification.md); ADR-0005 §10.
- Testes: **104 no total** (9 novos de F1.2 + ajustes em 4 testes existentes que contavam e-mails — o cadastro agora também dispara o de verificação).
- Validação: pipeline completo verde; migração `0006` no banco dev; smoke real na 3000 (register → verify 204 → login → `/me` verificado).

### 2026-12-10 — Sessão 3, parte 2 (recuperação P-12 + agendamento em 30 min)

- **Cron do agente ajustado a pedido do usuário: de 8h para 30 min** (`0 */30 * * * ?`, fuso
  do usuário, prioridade máxima). Observação de plataforma: o teto de ~3 disparos automáticos/dia
  continua valendo (excessos são ignorados pelo gateway); a cadência real de avanço permanece a
  das sessões ativas do agente.
- **Recuperação do incidente P-12** (2º recycle): repo restaurado de `download/serena.bundle`
  (clone com `main` + `HEAD`); árvore pré-rename descartada após diff confirmar que era exatamente
  `fdd9b27`; PGDATA com dirs internos recriados (`pg_notify`, `pg_tblspc`, etc.) e WAL replay —
  dados da sessão 3 preservados (bancos `serena`/`serena_test`, migrações, usuário do smoke);
  `node_modules` reinstalada; `apps/api/.env` e `scripts/refresh-bundle.sh` recriados.
- Validação pós-recuperação: pipeline completo verde (95 testes, arch, build); API na 3000 com
  `GET /` = "Serena API"; smoke real register 201 → login 200 (cookies `serena_*`);
  `/sandbox/github/status` operacional lendo o repo restaurado (branch `main`, `0af8f2e`, árvore limpa).

### 2026-12-10 — Sessão 3 (renomeio para Serena + execução periódica do plano)

- **Renomeio integral do projeto para Serena** (motivo: "PsicoManager" já existe como produto) —
  escopo completo e exceções deliberadas em
  [`docs/plans/2026-12-10-renomeio-serena.md`](plans/2026-12-10-renomeio-serena.md). Cookies
  passam a `serena_access`/`serena_refresh` (sem consumidores — pré-push, custo mínimo).
  Role/bancos do PostgreSQL embutido renomeados (role via superuser temporário; bancos recriados
  e remigrados do zero — `scripts/rename-postgres.js`).
- **Modelo de trabalho:** execução periódica do plano pelo agente (cron a cada 8h — 00:00/08:00/16:00
  no fuso do usuário, limite de 3 ciclos/dia da plataforma) até a conclusão de tudo que estiver nas
  ADRs e planos; cada ciclo retoma pelo kanban §3. Próximo item: F1.2 (verificação de e-mail).
- Validação: pipeline completo (95 testes, arch 98 módulos), migrações do zero no banco novo,
  smoke real com cookies novos, `GET /` = "Serena API", bundle `download/serena.bundle`.

### 2026-12-10 — Sessão 2, parte 2 (interface de envio + incidente P-11)

- Incidente P-11: recycle do sandbox perdeu `.git`, fontes parciais, `node_modules`, `~/.cache`,
  dirs do PG e `apps/api/.env` — recuperação integral via bundle + reinstalação; mitigações
  permanentes (`refresh-bundle.sh`, scripts auto-corretivos, `PGPORT` exportada).
- Feature: interface de envio ao GitHub na página de status (`POST /sandbox/github/push`,
  `GET /sandbox/github/status`, seção no `GET /`) com credencial 100% efêmera — commit `99205f9`;
  modelo de segurança documentado no runbook.
- Testes: 95 no total (14 novos); auditoria forense da credencial sem exposições.
- Docs: runbook reescrito (interface como caminho primário), PROJECT.md, plano de entrega.

### 2026-12-10 — Sessão de continuidade 2 (mudança do modelo de entrega)

- **Novo modelo de entrega:** projeto executando e sendo testado no sandbox (API na porta 3000 com
  painel de preview) + GitHub privado como fonte da verdade; fim das entregas por zip.
- Correções: carregamento de `apps/api/.env` em `dev`/`migrate` (`--env-file-if-exists`, engines
  `>=22.9.0`); reset do banco dev com checksum divergente (P-08).
- Novo: índice HTML em `GET /` + teste; scripts de ambiente do workspace
  (`pnpm.sh`, `quality-pipeline.sh`, `run-api.sh`); diretório achatado para `psicomanager/` (hoje `serena/`).
- Validação: pipeline completo (81 testes) + smoke test HTTP real + shutdown gracioso ~500ms.
- Documentação: runbook `docs/runbooks/github-privado.md`, plano
  `docs/plans/2026-12-10-entrega-sandbox-github.md`.
- Pendência entregue ao usuário: push inicial do GitHub (repo + PAT).

### 2026-12-10 — Sessão de continuidade 1 (este documento)

- Diagnóstico e validação integral da Fase 0 (ver §1).
- Correções: `pnpm-workspace.yaml` (`allowBuilds`).
- Documentação: criação de `docs/PROJECT.md`, `docs/plans/2026-12-10-fase1-identity.md`, `docs/adr/0005-identity-sessoes-e-senha.md`.
- Implementação F1.1 — módulo `identity` completo (detalhes no plano e nos commits):
  - Migração `0004_identity_init.sql` (tabelas `identity.users`, `identity.sessions`, `identity.password_reset_tokens`).
  - Domínio: política de senha (NIST 800-63B), política de bloqueio progressivo, gerador de tokens opacos.
  - Aplicação: `Register`, `Login`, `SessionService` (rotação de refresh, revogação), `RequestPasswordReset`, `ResetPassword`, `ChangePassword`; `AuthGuard`/`RequireRole`.
  - Infra: repositório PG, hasher argon2id (`@node-rs/argon2`).
  - Interface: `POST /v1/auth/*` + `GET /v1/auth/me`, cookies `HttpOnly` `SameSite=Lax`.
  - `notifications`: porta `RecipientDirectory` (inversão — sem dependência de código de `identity`), handler de `PasswordResetRequested.v1`, template neutro de redefinição.
  - Config: novas variáveis (ver `.env.example`).
  - Testes: unitários de políticas (14) + integração HTTP completa (17) + composition root (7).
- Remoção do `walking-skeleton`: código excluído, migração `0005_skeleton_drop.sql` (DROP SCHEMA), teste E2E substituído pelo fluxo real (`src/__tests__/api.int.test.ts` e `src/__tests__/identity.int.test.ts`).
- Bugs encontrados e corrigidos durante a implementação (registro completo no plano §9): contador de tentativas rolava back com a transação do erro; `AuthGuard` sem `@Inject` explícito (sem `emitDecoratorMetadata`); teste E2E de módulo violava regra de arquitetura.
- Pendências abertas desta sessão: ver §3 "Pendentes".

## 6. Decisões técnicas (registro rápido)

> Decisões estruturais vivem em `docs/adr/`. Aqui ficam decisões menores e remisses de decisões do plano.

| Data       | Decisão                                                                                                                                                                                                                             | Motivo                                                                                                                                                          | Referência                             |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| 2026-12-10 | `allowBuilds: esbuild` no workspace                                                                                                                                                                                                 | pnpm 12 bloqueia postinstall por padrão e falha o install                                                                                                       | commit `f6d599a`                       |
| 2026-12-10 | Sessões opacas em banco (não JWT), access 20 min + refresh 30 d com rotação                                                                                                                                                         | Revogação real no logout; MVP monousuário; 1 query/request aceitável                                                                                            | ADR-0005                               |
| 2026-12-10 | `@node-rs/argon2` (napi pré-compilado)                                                                                                                                                                                              | Evita node-gyp no CI/Docker; parâmetros OWASP (m=19456, t=2, p=1)                                                                                               | ADR-0005                               |
| 2026-12-10 | `notifications` resolve destinatário pela porta `RecipientDirectory` (tipagem estrutural, ligada no composition root)                                                                                                               | Evita ciclo `identity → notifications → identity` no grafo de módulos                                                                                           | ADR-0005                               |
| 2026-12-10 | Token de reset no payload do evento/notificação                                                                                                                                                                                     | Necessário para o e-mail; mitigado por expiração 60 min + uso único + hash                                                                                      | ADR-0005, P-05                         |
| 2026-12-10 | D-09/D-10/D-14 do plano: acatadas as recomendações                                                                                                                                                                                  | User global + Patient por profissional; verificação de e-mail e 2FA entram de forma faseada (F1.2/F1.3); fuso por profissional (F1.4)                           | plano §18                              |
| 2026-12-10 | F1.2: verificação de e-mail **não bloqueia login**; exigência efetiva (ex.: agendar) fica como critério de negócio explícito em F1.6/F3                                                                                             | Usuário que perde o e-mail não fica trancado fora; front cobra pendência via `emailVerifiedAt` no `/me`                                                         | plano F1.2 §3 (D-F1.2-4), ADR-0005 §10 |
| 2026-12-10 | Contador de falhas de login em transação própria, com incremento atômico (`UPDATE ... RETURNING`)                                                                                                                                   | Gravação precisa sobreviver ao erro que a origina; elimina corrida entre tentativas paralelas                                                                   | plano F1.1 §9                          |
| 2026-12-10 | Testes E2E que sobem a `AppModule` vivem em `src/__tests__/` (composition root)                                                                                                                                                     | Regra de arquitetura `modules-do-not-import-platform-or-app`                                                                                                    | plano F1.1 §9                          |
| 2026-12-10 | Injeção no identity sempre com `@Inject(TOKEN)` explícito                                                                                                                                                                           | Sem `emitDecoratorMetadata` (ADR-0001), Nest não resolve por tipo                                                                                               | ADR-0001/0005                          |
| 2026-12-10 | `.env` carregado por `--env-file-if-exists` (Node nativo), sem dependência de dotenv; env real tem precedência                                                                                                                      | O arquivo era documentado mas nunca carregado; zero dependências novas; `engines >= 22.9.0`                                                                     | Sessão 2, P-08                         |
| 2026-12-10 | `GET /` serve índice HTML estático (não JSON)                                                                                                                                                                                       | Painel de preview exige HTTP 200 na raiz; página orientada a humanos, saúde real em `/healthz` `/readyz`                                                        | Sessão 2                               |
| 2026-12-10 | Credencial GitHub **efêmera** via credential helper 0700 em tmpdir (nunca argv/env/config/log), em vez de criptografia em repouso                                                                                                   | Chave de descriptografia teria de viver nos mesmos arquivos — persistir não adiciona segurança; charset estrito + sanitização + verificação ls-remote           | Sessão 2 p2, `sandbox/github-push.ts`  |
| 2026-12-10 | Ferramentas de sandbox atrás de `SANDBOX_TOOLS_ENABLED` (rotas nem registradas quando false)                                                                                                                                        | Superfície zero em produção; página de status renderiza a seção apenas quando ligado                                                                            | Sessão 2 p2                            |
| 2026-12-10 | F1.3: TOTP implementado no próprio domínio (RFC 6238 + Base32 puros, testados contra vetores do RFC), sem dependência externa                                                                                                       | Função pura pequena e crítica de segurança; evita supply-chain; precedente `node:crypto` no domínio                                                             | plano F1.3 D-F1.3-1, ADR-0005 §11      |
| 2026-12-10 | F1.3: secret TOTP cifrado em repouso (AES-256-GCM, chave `TOTP_ENC_KEY` de config); recovery codes `XXXX-XXXX` com hash que normaliza internamente; login em duas etapas com challenge uso único; reset de senha não desativa o 2FA | Secret precisa ser recuperável (hash não serve); bloqueio progressivo de conta limita brute force do código; e-mail de recuperação não pode virar bypass do 2FA | plano F1.3 D-F1.3-2..8, ADR-0005 §11   |
| 2026-12-10 | `PLATFORM_TOKENS` movido para `platform/tokens.ts` (re-export de `platform.module`)                                                                                                                                                 | Controllers de `http/` injetam config sem ciclo de import com o módulo que os registra (depcruise)                                                              | Sessão 2 p2                            |
| 2026-12-10 | Projeto renomeado **PsicoManager → Serena** (pacotes, cookies `serena_*`, branding, CI/docker, role/bancos PG, diretório); palavras de domínio, nome do arquivo do plano-fonte do cliente e histórico git preservados               | Nome colidia com produto existente; renomear pré-push = custo mínimo (sem consumidores da API)                                                                  | plano `2026-12-10-renomeio-serena.md`  |
