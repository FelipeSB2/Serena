# Plano F1.4 — módulo `professionals` (M02)

> Data: 2026-12-10 · Origem: kanban §3 de `docs/PROJECT.md` · Fonte funcional: plano §3.6, §3.7, §8, M02 (§6), D-14
> Estado: **executado neste ciclo** · Dependências: F1.1–F1.3 concluídas

## 1. Objetivo

M02 é o **tenant** do sistema: identidade de exibição do profissional, fuso horário (D-14) e
situação. Fecha o P-07 (`Actor.professionalId` null) e cria o seed da profissional única do MVP
**com senha inicial que força troca no primeiro login**. Multi-tenancy nasce aqui (spec §13):
toda tabela de negócio subsequente (patients, catalog…) referencia `professionals.professionals(id)`.

Fora do escopo (donos futuros): disponibilidade (M08), política de cancelamento (M10),
carência (M07) — **cada módulo é dono das suas próprias configurações** (M02 §6 do plano).

## 2. Decisões

| #         | Decisão                                                                                                                                                                                | Justificativa                                                                                                                                                                                             |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-F1.4-1  | Tabela `professionals.professionals` com `user_id UNIQUE` (1:1 no MVP)                                                                                                                 | "1 profissional no MVP, código nasce multi-tenant" (plano §1); relação user↔tenant única evita ambiguidade no `Actor`                                                                                     |
| D-F1.4-2  | `registry_code` NULLABLE (2–60 chars quando informado)                                                                                                                                 | Nem todo cadastro tem o registro à mão no ato da criação; validação de formato é do domínio                                                                                                               |
| D-F1.4-3  | `timezone` NOT NULL, default `America/Sao_Paulo`, validado contra IANA (`Intl.DateTimeFormat`)                                                                                         | D-14: fuso por profissional, padrão do Brasil; persistência UTC continua (§3.7)                                                                                                                           |
| D-F1.4-4  | `version integer` com bloqueio otimista no PATCH                                                                                                                                       | Convenção §8.3 (colunas padrão); edição concorrente de perfil é real com STAFF futuro                                                                                                                     |
| D-F1.4-5  | Porta estrutural `TenantDirectory` **em identity** (`getProfessionalIdForUser`), ligada no composition root ao repositório de `professionals`                                          | Padrão ADR-0005 §7 (notifications↔identity): identity NÃO importa professionals; `resolveActor` consulta a porta e preenche `Actor.professionalId`                                                        |
| D-F1.4-6  | Senha inicial forçando troca: `identity.users.must_change_password` + token opaco de uso único (TTL configurável, hash no banco)                                                       | Kanban F1.4 ("seed com senha inicial forçando troca"); espelha o padrão do challenge 2FA (F1.3): **nenhuma sessão é emitida antes da troca**                                                              |
| D-F1.4-7  | Ordem do login: senha OK → `must_change_password` → 2FA                                                                                                                                | Obrigação de troca vem primeiro; após trocar, o próximo login pede 2FA se ativo. `CompleteForcedPasswordChange` emite a sessão na mesma resposta (posse do token prova identidade, como no 2FA challenge) |
| D-F1.4-8  | Seed = CLI `pnpm --filter @serena/api seed` (idempotente por e-mail) que monta os componentes REAIS do shared-kernel (UnitOfWork, Outbox, EventFactory) e chama os use cases do módulo | Zero duplicação de lógica; `ProfessionalCreated` vai pelo outbox; `run-api.sh` roda o seed após migrar, então o preview sempre tem a profissional                                                         |
| D-F1.4-9  | Senha inicial gerada aleatoriamente e impressa UMA vez no stdout do seed                                                                                                               | Único canal para o operador; igual ao `EMAIL_DRIVER=console` de dev. Troca obrigatória no 1º login neutraliza o risco; nunca vai para logs da API                                                         |
| D-F1.4-10 | Sem transição de status via HTTP nesta fase (só o invariante `assertProfessionalActive`)                                                                                               | Plano M02 lista apenas `ProfessionalCreated`/`ProfessionalTimezoneChanged`; necessidade de UI virá com gestão de profissionais (V2)                                                                       |
| D-F1.4-11 | Endpoints HTTP mínimos: `GET/PATCH /v1/professionals/me` (leitura do próprio tenant + fuso/nome/registro)                                                                              | Superfície /me é anti-IDOR por construção (resolve pelo ator); aditivo à tabela §10 do plano; dá vida ao módulo no preview antes dos shells (F1.7)                                                        |
| D-F1.4-12 | `/me` (identity) passa a expor `professionalId` do `Actor`                                                                                                                             | Consome a porta D-F1.4-5; o front precisa do tenant para escopar chamadas                                                                                                                                 |

## 3. Migrações

- `0008_professionals_init.sql` — schema `professionals`; tabela com FK `user_id → identity.users(id)`,
  `UNIQUE(user_id)`, CHECK de status, `version`, timestamps.
- `0009_forced_password_change.sql` — `identity.users.must_change_password boolean NOT NULL DEFAULT false`;
  tabela `identity.initial_change_tokens` (id, user_id, token_hash UNIQUE, expires_at, used_at, created_at).

## 4. Módulo `professionals`

```
modules/professionals/
├── domain/professional.ts        # entidade, validações (IANA, nome, registro), statuses
├── application/
│   ├── ports.ts                  # ProfessionalRepository, UserDirectory (porta p/ identity)
│   ├── create-professional.ts    # CreateProfessional → ProfessionalCreated.v1
│   ├── get-professional.ts       # GetProfessional + assertProfessionalActive
│   └── update-professional.ts    # UpdateOwnProfessional → ProfessionalTimezoneChanged.v1 (version otimista)
├── infrastructure/
│   ├── pg-professionals-repository.ts
│   └── migrations/0008_professionals_init.sql
├── interface/
│   ├── tokens.ts                 # PROFESSIONALS_TOKENS
│   └── professionals.controller.ts  # GET/PATCH /v1/professionals/me (RequireRole PROFESSIONAL)
├── professionals.module.ts
└── public-api.ts                 # TenantContext, assertProfessionalActive, tokens, module
```

Eventos (contratos, §16.3): `ProfessionalCreated.v1 {professionalId, userId, displayName, timezone}`
e `ProfessionalTimezoneChanged.v1 {professionalId, fromTimezone, toTimezone}` — `tenantId` = id do profissional.

## 5. Mudanças em identity

1. `users` ganha `mustChangePassword` (linhas novas e existentes = false).
2. `Login`: ramo `forced-password-change` antes do 2FA (sem sessão; token de troca, uso único).
3. Novo caso de uso `CompleteForcedPasswordChange`: consome token, troca senha (argon2id,
   política padrão), limpa a flag, revoga sessões do usuário, emite sessão completa.
4. `POST /v1/auth/password/initial-change` `{changeToken, newPassword}` → cookies + `user`.
5. Porta `TenantDirectory` (opcional via `IdentityModule.register`); `resolveActor` preenche
   `Actor.professionalId`; `/me` passa a expor o campo (quebra nenhuma resposta existente — aditivo).

## 6. Seed (CLI)

- `src/platform/cli/seed.ts` (lógica em `seed-run.ts`, reusável pelos testes de integração):
  conexão pg real → PgUnitOfWork/PgOutbox/EventFactory/UuidV7Generator/SystemClock →
  1. se o user PROFESSIONAL não existe: `insertUser` (argon2id, `must_change_password=true`);
  2. `CreateProfessional` dentro de transação com outbox.
- Config: `SEED_PROFESSIONAL_EMAIL` (default `psicologa@serena.local`), `SEED_PROFESSIONAL_NAME`
  (default `Dra. Serena (demonstração)`), `SEED_PROFESSIONAL_PASSWORD` (gerada se ausente).
- Idempotência: 2ª execução é no-op (`já existe`).
- `scripts/run-api.sh`: `migrate` → `seed` → `dev` (preview sempre com tenant pronto).

## 7. Testes (alvo: pipeline 100% verde)

- **Unit** (`professionals/__tests__/professional.unit.test.ts`): fuso IANA válido/inválido/UTC,
  limites de nome (2–120), registro opcional (2–60), statuses.
- **Integração** (`__tests__/professionals.int.test.ts`, PG real):
  1. seed idempotente (2× → mesmo tenant; evento no outbox);
  2. login com senha inicial → `passwordChangeRequired` + changeToken, **sem cookies**;
  3. `initial-change` com token reusado/expirado → 401; com token válido → sessão + senha nova;
  4. login subsequente → sessão direta (e 2FA se ativo — ordem D-F1.4-7);
  5. `GET /v1/professionals/me`: 200 PROFESSIONAL, 403 PATIENT, 401 anônimo;
  6. `PATCH /me` muda fuso → evento + version+1; fuso inválido → 400; conflito de versão → 409;
  7. **vazamento de tenant**: dois profissionais (A e B); `Actor.professionalId` de cada um
     resolve o PRÓPRIO tenant em `/me`; nenhum endpoint aceita id alheio (superfície /me);
  8. `assertProfessionalActive`: tenant INATIVO → `PROFESSIONAL_INACTIVE`.
- `kit.reset` passa a truncar o schema `professionals`.

## 8. Pronto quando

- [x] Profissional único via seed, idempotente, evento no outbox.
- [x] Todo repositório subsequente herda o padrão tenant (FK + testes de vazamento desta fase verdes).
- [x] `Actor.professionalId` preenchido (P-07 fechado).
- [x] Pipeline completo verde + smoke HTTP real na 3000.
