# Plano F1.6 — módulo `catalog` (M04)

> Data: 2026-12-10 · Origem: kanban §3 de `docs/PROJECT.md` · Fonte funcional: M04 (§6), spec §4.1, §8.3
> Estado: **executado neste ciclo** · Dependências: F1.5 concluída (`ProfessionalsModule @Global`)

## 1. Objetivo

Modelos comerciais de pacote por tenant. Fecha o "Pronto quando" do M04: exemplos
"Essencial" e "Completo" da spec **cadastráveis e editáveis** (seed demo idempotente +
API de CRUD) e pacote inativo **não aparece ao paciente**.

## 2. Decisões

| #        | Decisão                                                                                                                                                               | Justificativa                                                                                                                            |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| D-F1.6-1 | Tabela `catalog.package_templates` com `UNIQUE (professional_id, lower(name))`                                                                                        | Nome duplicado dentro do mesmo tenant confunde UI/compra; entre tenants é permitido                                                      |
| D-F1.6-2 | Invariantes no domínio: sessões/duração/validade > 0, valor ≥ 0 (inteiro em centavos, §8.3)                                                                           | Invariantes do M04; boundary zod duplica o essencial (400) e os unit testam o domínio (422)                                              |
| D-F1.6-3 | `PackageTerms` VO imutável com `templateVersion` + `issuedAt`                                                                                                         | Snapshot consumido pelo M05 — "alterar modelo não afeta pacotes já adquiridos"                                                           |
| D-F1.6-4 | Um único evento `PackageTemplateChanged.v1` com `change: created\|updated\|activated\|deactivated`                                                                    | O plano lista UM evento para o módulo; consumidores filtram por `change`                                                                 |
| D-F1.6-5 | Versão++ em qualquer mudança (update/status); bloqueio otimista com `expectedVersion`                                                                                 | Convenção §8.3; conflito → 422 `VERSION_CONFLICT`                                                                                        |
| D-F1.6-6 | Visibilidade: `GET /v1/packages` — PROFESSIONAL vê tudo do próprio tenant; PATIENT vê só os ATIVOS do único tenant ativo (mesma regra D-F1.5-5 do MVP)                | "Pacote inativo não aparece ao paciente"                                                                                                 |
| D-F1.6-7 | `GET /v1/packages/:id/terms` — profissional do tenant (qualquer status) ou paciente (só ACTIVE); outro tenant → 404 neutro                                            | anti-IDOR/anti-enumeração consistente com F1.4/F1.5                                                                                      |
| D-F1.6-8 | Seed cria os modelos demo **Essencial** (4×50min, R$ 800,00, 90d) e **Completo** (8×50min, R$ 1.480,00, 180d), idempotente, valores de demonstração editáveis via API | "Pronto quando" pede os exemplos cadastráveis; valores marcados como demo (não são fatos de negócio da spec original, que não os define) |
| D-F1.6-9 | Controller injeta `PROFESSIONALS_TOKENS.REPOSITORY` com `@Inject` explícito                                                                                           | ADR-0001 §3 (sem emitDecoratorMetadata) — descoberto pelo teste de vazamento (500 → correção)                                            |

## 3. Migração `0011_catalog_init.sql`

Schema `catalog`; tabela com CHECKs das invariantes no banco (defesa em profundidade),
índice de ativos por tenant.

## 4. Testes

Unit: invariantes (incl. valor 0 aceito / negativo e não-inteiro rejeitados) e snapshot
`PackageTerms` entre versões. Integração: seed demo idempotente, create/update/status com
eventos filtrados por `templateId`, paciente não vê inativo nem lê termos dele, conflito de
versão 422, vazamento entre tenants 404 neutro, nome duplicado 409.

## 5. Pronto quando

- [x] Essencial/Completo cadastráveis e editáveis (seed + CRUD na API).
- [x] Pacote inativo não aparece ao paciente (lista e terms).
