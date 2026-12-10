# PsicoManager — Registro do Projeto (continuidade)

> **Propósito:** este é o documento central de continuidade. Qualquer sessão nova começa aqui.
> Última atualização: 2026-12-10 · Mantenedor: agente de continuidade
> Documentos irmãos: [Plano de desenvolvimento](../../../upload/PsicoManager_Plano_de_Desenvolvimento.md) (fonte da verdade funcional) · `docs/adr/` (decisões estruturais) · `docs/plans/` (planos de ações complexas)

---

## 1. Estado atual (visão de alto nível)

| Fase (plano §15)               | Estado                   | Observações                                                                                                                      |
| ------------------------------ | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| **0 — Fundação**               | **Concluída e validada** | Walking skeleton cumpriu seu papel e foi removido na F1.1                                                                        |
| **1 — Identidade e cadastros** | **Em andamento**         | **F1.1 `identity` concluída** (ver §2.2); F1.2–F1.7 pendentes; `professionals`, `patients`, `catalog` e shells web não iniciados |
| 2–6                            | Não iniciadas            | —                                                                                                                                |

**Validação executada em 2026-12-10 (ambiente local, PostgreSQL 16 real):**
`pnpm install` ok (após fix do `allowBuilds`) · `format:check`, `lint`, `typecheck`, `arch` ok · **80 testes passando (39 unit + 41 integração)** · `build` ok · migrações aplicadas do zero e incremental · API sobe (`/healthz`, `/readyz`) · **fluxo real de recuperação de senha validado ponta a ponta** (endpoint → identity → DB → outbox → job → e-mail) · idempotência de API verificada no diagnóstico da Fase 0 (replay = mesma resposta; corpo diferente na mesma chave = 409 `IDEMPOTENCY_KEY_REUSED`).

**Ambiente de trabalho desta sessão (não versionado no repo):**

- PostgreSQL 16 portável em `/home/z/my-project/.postgres` (usuário `psico`, porta `54329`, bancos `psicomanager` e `psicomanager_test`), levantado por `scripts/setup-postgres.sh` (raiz do workspace, fora do repo).
- Sem Docker disponível no sandbox; o `docker-compose.yml` do projeto permanece a forma canônica de subir o banco local.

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

Migração `0004` (`identity.users`, `identity.sessions`, `identity.password_reset_tokens`) · domínio (política de senha NIST 800-63B, bloqueio 5/10/15 → 15 min/1 h/24 h, tokens opacos 256 bits com SHA-256 no banco) · aplicação (`Register`, `Login`, `SessionService` com rotação de refresh, `RequestPasswordReset`, `ResetPassword`, `ChangePassword`; `AuthGuard`/`RequireRole`) · infra (repositório PG, hasher argon2id `@node-rs/argon2`) · interface (`POST /v1/auth/*`, cookies `HttpOnly` `SameSite=Lax`) · eventos `UserRegistered.v1` e `PasswordResetRequested.v1`. Detalhes, contratos e achados técnicos: [docs/plans/2026-12-10-fase1-identity.md](plans/2026-12-10-fase1-identity.md). Decisões: [ADR-0005](adr/0005-identity-sessoes-e-senha.md).

### 2.3. Não iniciado (dependências em ordem)

1. `professionals` (M02) — destrava seed da profissional, `TenantContext` completo e `Actor.professionalId` (P-07).
2. `patients` (M03) — depende de identity + professionals.
3. `catalog` (M04) — depende de professionals.
4. `packages/contracts` e `packages/ui` + shells `web-patient`/`web-admin` (M15/M16).

## 3. Tarefas (kanban)

### Concluídas nesta sessão (2026-12-10)

- [x] Diagnóstico completo do material existente (código, docs, ADRs, histórico git).
- [x] Validação real da Fase 0 (instalação, testes, build, migrações, API, walking skeleton, idempotência).
- [x] Fix `pnpm-workspace.yaml`: `allowBuilds: esbuild` — sem isso, `pnpm install --frozen-lockfile` falha com `ERR_PNPM_IGNORED_BUILDS` no pnpm 12 (derrubaria CI e Dockerfile).
- [x] Investigação de suspeita de corrupção no `ci.yml` (`branches: ain]`): **descartada** — artefato de exibição de terminal (a sequência `[m` é interpretada como código ANSI); os bytes reais estão corretos (`branches: [main]`, verificado por hexdump no zip e nos blobs git).
- [x] Criação desta estrutura documental de continuidade + plano F1.1 + ADR-0005.
- [x] F1.1: módulo `identity` completo — registro, login, sessões opacas com rotação de refresh, logout, recuperação de senha (primeiro fluxo real de e-mail), troca de senha, bloqueio progressivo, `AuthGuard`/`RequireRole`, eventos; 80 testes verdes.
- [x] Remoção do `walking-skeleton` (código + migração `0005` DROP SCHEMA + rota + wiring), com os testes genéricos do composition root preservados em `src/__tests__/api.int.test.ts`.

### Pendentes (ordenadas por prioridade/dependência)

- [ ] **F1.2** — verificação de e-mail no cadastro (D-10): tabela `email_verification_tokens`, endpoint `/v1/auth/verify-email`, reenvio com rate limit.
- [ ] **F1.3** — 2FA TOTP para a profissional (D-10).
- [ ] **F1.4** — módulo `professionals` (M02): tabela, seed da profissional (com senha inicial forçando troca), fuso horário (D-14), `assertProfessionalActive`, preenchimento de `Actor.professionalId`.
- [ ] **F1.5** — módulo `patients` (M03).
- [ ] **F1.6** — módulo `catalog` (M04).
- [ ] **F1.7** — `packages/contracts` (Zod + OpenAPI) e shells de `web-patient`/`web-admin`.
- [ ] Dívidas menores: teste de migração incremental (hoje só "do zero" no global-setup; a F1.1 validou incremental manualmente no banco dev); rate limit por IP (hoje só por conta); limpeza/retenção de `outbox`/`processed_events` (Fase 6); `problem-details` traduz mensagens cruas de HttpException do Nest (menor).

## 4. Problemas identificados / fragilidades

| #    | Problema                                                                                                             | Gravidade | Estado                                                                                                              |
| ---- | -------------------------------------------------------------------------------------------------------------------- | --------- | ------------------------------------------------------------------------------------------------------------------- |
| P-01 | `pnpm install --frozen-lockfile` falhava com pnpm 12 (`ERR_PNPM_IGNORED_BUILDS`, esbuild) — afetaria CI e Dockerfile | Alta      | **Corrigido** (`allowBuilds`)                                                                                       |
| P-02 | Suspeita de byte ESC no `ci.yml`                                                                                     | —         | **Investigado e descartado** (artefato de exibição; bytes corretos)                                                 |
| P-03 | Sem ambiente staging/deploy (exigia infra de hospedagem)                                                             | Média     | Pendente (Fase 6 / decisão de hospedagem)                                                                           |
| P-04 | Papéis de banco `migrator_role`/`app_role` não existem                                                               | Baixa     | Planejado para Fase 2 (ledger imutável)                                                                             |
| P-05 | Tokens de recuperação transitam no payload do evento/outbox e da notificação (necessário para o e-mail)              | Média     | Mitigado: expiração 60 min, uso único, hash no banco; retenção/limpeza do outbox na Fase 6 (registrado no ADR-0005) |
| P-06 | Bloqueio de conta é por conta (não por IP) — ataque distribuído em muitas contas não é mitigado                      | Média     | Registrado; rate limit por IP no platform (proxy/limiter) na Fase 6                                                 |
| P-07 | `Actor.professionalId` ficou `string \| null` até M02 existir                                                        | Baixa     | Temporário; M02 (F1.4) fecha                                                                                        |

## 5. Registro de alterações (changelog de sessões)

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

| Data       | Decisão                                                                                                               | Motivo                                                                                                                                | Referência       |
| ---------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | ---------------- |
| 2026-12-10 | `allowBuilds: esbuild` no workspace                                                                                   | pnpm 12 bloqueia postinstall por padrão e falha o install                                                                             | commit `f6d599a` |
| 2026-12-10 | Sessões opacas em banco (não JWT), access 20 min + refresh 30 d com rotação                                           | Revogação real no logout; MVP monousuário; 1 query/request aceitável                                                                  | ADR-0005         |
| 2026-12-10 | `@node-rs/argon2` (napi pré-compilado)                                                                                | Evita node-gyp no CI/Docker; parâmetros OWASP (m=19456, t=2, p=1)                                                                     | ADR-0005         |
| 2026-12-10 | `notifications` resolve destinatário pela porta `RecipientDirectory` (tipagem estrutural, ligada no composition root) | Evita ciclo `identity → notifications → identity` no grafo de módulos                                                                 | ADR-0005         |
| 2026-12-10 | Token de reset no payload do evento/notificação                                                                       | Necessário para o e-mail; mitigado por expiração 60 min + uso único + hash                                                            | ADR-0005, P-05   |
| 2026-12-10 | D-09/D-10/D-14 do plano: acatadas as recomendações                                                                    | User global + Patient por profissional; verificação de e-mail e 2FA entram de forma faseada (F1.2/F1.3); fuso por profissional (F1.4) | plano §18        |
| 2026-12-10 | Contador de falhas de login em transação própria, com incremento atômico (`UPDATE ... RETURNING`)                     | Gravação precisa sobreviver ao erro que a origina; elimina corrida entre tentativas paralelas                                         | plano F1.1 §9    |
| 2026-12-10 | Testes E2E que sobem a `AppModule` vivem em `src/__tests__/` (composition root)                                       | Regra de arquitetura `modules-do-not-import-platform-or-app`                                                                          | plano F1.1 §9    |
| 2026-12-10 | Injeção no identity sempre com `@Inject(TOKEN)` explícito                                                             | Sem `emitDecoratorMetadata` (ADR-0001), Nest não resolve por tipo                                                                     | ADR-0001/0005    |
