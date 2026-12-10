# Plano — Renomeio do projeto: PsicoManager → Serena

> **Data:** 2026-12-10 · **Status:** concluído · **Sessão:** 3 (continuidade)
> Contexto: decisão do usuário — "PsicoManager" já existe como produto; o projeto passa a se
> chamar **Serena**. Renomear antes do push inicial (sem consumidores da API, sem release) é o
> momento de custo mínimo: nada de migração de marca em contratos publicados.

## 1. Problema

Nome do produto colide com um produto existente. Identidade inconsistente (repo GitHub, pacotes,
branding) atrasaria o push inicial e deixaria dívida de renaming espalhada.

## 2. Escopo do renomeio (o que mudou)

| Camada                             | De                                                                                                   | Para                                                                                                                                   |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Pacotes (npm)                      | `psicomanager`, `@psicomanager/api`                                                                  | `serena`, `@serena/api`                                                                                                                |
| Cookies de sessão (ADR-0005)       | `pm_access` / `pm_refresh`                                                                           | `serena_access` / `serena_refresh`                                                                                                     |
| Branding                           | página de status, logger (`service`), assuntos/corpos de e-mail                                      | idem, "Serena"                                                                                                                         |
| Denylist de senha trivial          | `psicomanager`, `psicomanager1`                                                                      | `serena`, `serena1`                                                                                                                    |
| CI (GitHub Actions)                | serviço PG `psico`/`psicomanager_test`, imagem `psicomanager-api`, `@psicomanager/core`              | `serena`/`serena_test`, `serena-api`, `@serena/core`                                                                                   |
| docker-compose + infra/initdb      | `psico`/`psicomanager(_test)`                                                                        | `serena`/`serena(_test)`                                                                                                               |
| Sandbox: diretório                 | `/home/z/my-project/psicomanager`                                                                    | `/home/z/my-project/serena`                                                                                                            |
| Sandbox: PostgreSQL embutido       | role `psico`, bancos `psicomanager`/`psicomanager_test`                                              | role `serena`, bancos `serena`/`serena_test` (role renomeada via `ALTER ROLE`; bancos recriados e migrados do zero; antigos removidos) |
| Detalhes internos                  | prefixos de tmpdir (`pm-push-` etc.), chave localStorage (`pm:gh-url`), heredoc do credential helper | `serena-*`, `serena:gh-url`, `SERENAEOF`                                                                                               |
| Bundle de backup                   | `download/psicomanager.bundle`                                                                       | `download/serena.bundle`                                                                                                               |
| Repo GitHub (a criar pelo usuário) | —                                                                                                    | **nome `serena`** (privado) — ver runbook                                                                                              |

## 3. O que NÃO muda (deliberado)

- **Palavras de domínio** ("atendimentos psicológicos", "psicóloga", "paciente") — descrevem o
  negócio, não a marca.
- **Nome do arquivo do plano-fonte** (`PsicoManager_Plano_de_Desenvolvimento.md`, em `upload/`) —
  documento original do cliente, imutável; as referências apontam para o nome real do arquivo.
- **Histórico git** — commits antigos mencionam PsicoManager e é assim que deve ser (a história
  não se reescreve; o rename é visível como um commit novo).
- **Documentos históricos** (ex.: plano de entrega da sessão 2, changelog de sessões passadas em
  `PROJECT.md`) preservam os nomes da época onde NARRAM o passado; o plano do renomeio é o registro
  da transição.
- **Schemas SQL e nomes de tabela** (`identity`, `platform`, `notifications`, `users`, …) — nunca
  contiveram a marca.
- **Nomes de template de notificação** (`identity.password-reset` etc.) — estáveis por design.

## 4. Execução

1. `sed` auditável com padrões explícitos (`PsicoManager→Serena`, `psicomanager→serena`,
   `pm_access→serena_access`, `psico:psico→serena:serena`, …) sobre a lista fechada de arquivos —
   nenhum `s/psico/serena/` genérico (protege "psicológicos").
2. Proteção explícita do nome do arquivo do plano (restaurado pós-sed) e do doc histórico da
   sessão 2 (excluído do sed).
3. Correção manual de narrações históricas que o sed alcançou indevidamente (PROJECT.md).
4. Workspace: sed nos 5 scripts (`run-api.sh`, `quality-pipeline.sh`, `setup-postgres.sh`,
   `pnpm.sh`, `refresh-bundle.sh`) + `mv` do diretório do repo.
5. PostgreSQL embutido: `ALTER ROLE psico RENAME TO serena`; `CREATE DATABASE serena/serena_test`;
   migrações reaplicadas do zero; `DROP DATABASE` dos antigos.
6. `pnpm install` (valida o lockfile após o rename dos pacotes) + pipeline completo.
7. Auditoria final: `rg -i` não retorna o nome antigo fora das exceções da §3.

## 5. Riscos e mitigações

| Risco                                         | Mitigação                                                                                  |
| --------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Restar alguma referência esquecida            | `rg -i --hidden` pós-renomeio com allowlist explícita (arquivo do plano + docs históricos) |
| Lockfile desincronizar com novos nomes        | `pnpm install` (não-frozen) + commit do diff                                               |
| `node_modules` quebrar após `mv` do diretório | hardlinks/paths relativos sobrevivem ao move; se falhar, reinstalar                        |
| Perda do banco dev                            | banco dev é descartável (dados de smoke test); migrações re-aplicadas do zero              |
| Cookies renomeados quebrarem clientes         | nenhum cliente existe (pré-push) — este é exatamente o momento de trocar                   |

## 6. Critérios de conclusão

- [x] Auditoria `rg`: nome antigo só em arquivo do plano-fonte e docs históricos.
- [x] Pipeline completo verde no sandbox (95 testes).
- [x] API no ar na porta 3000 com página "Serena API" e ferramentas do sandbox íntegras.
- [x] PG embutido: role `serena`, bancos `serena`/`serena_test`, antigos removidos.
- [x] Commit convencional + `download/serena.bundle` atualizado.
