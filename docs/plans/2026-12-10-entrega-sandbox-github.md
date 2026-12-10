# Plano — Mudança do modelo de entrega: sandbox + GitHub privado

> **Data:** 2026-12-10 · **Status:** concluído · **Sessão:** 2 (continuidade)
> Contexto: o usuário pediu que a entrega deixe de ser um zip e passe a ser (a) o projeto rodando e
> sendo testado no próprio ambiente sandbox e (b) versionado em repositório GitHub privado.

## 1. Problema

- A entrega anterior foi um arquivo zip (`psicomanager-fase1-f1.1.zip`): congela um estado, não
  executa, não valida e quebra a continuidade entre sessões (o agente revalidava tudo do zero).
- Sem fonte da verdade remota, o histórico git local é o único registro — frágil para um projeto
  que atravessa sessões e dispositivos.

## 2. Solução adotada

1. **Sandbox como ambiente de execução e teste permanente:**
   - API sobe na porta 3000 (única exposta pelo painel de preview) via `scripts/run-api.sh`
     (detached, log em `logs/api.log`), com PostgreSQL 16 embutido (`scripts/setup-postgres.sh`).
   - Pipeline de qualidade reproduzível no sandbox via `scripts/quality-pipeline.sh` (o mesmo do CI).
   - Painel de preview mostra a página de status da API (novo `GET /`).
2. **GitHub privado como fonte da verdade:** runbook
   [`docs/runbooks/github-privado.md`](../runbooks/github-privado.md) — exige ação única do
   usuário (criar repo + fine-grained PAT); o agente só pusha com token efêmero.

## 3. Módulos afetados e mudanças

| Onde                                                 | Mudança                                                                                                                                              | Tipo  |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `apps/api/src/platform/http/status.controller.ts`    | **Novo** — índice HTML legível em `GET /` (necessário p/ preview; health real segue em `/healthz` `/readyz`)                                         | feat  |
| `apps/api/package.json`, `package.json`, `README.md` | `dev`/`migrate` carregam `apps/api/.env` via `--env-file-if-exists` (o arquivo era documentado mas nunca carregado); `engines.node >= 22.9.0`        | fix   |
| `apps/api/src/__tests__/api.int.test.ts`             | Teste do `GET /` (200, text/html, conteúdo)                                                                                                          | test  |
| Workspace `scripts/` (fora do repo)                  | `pnpm.sh` (resolve pnpm sem instalação global), `quality-pipeline.sh`, `run-api.sh`; diretório achatado `psicomanager/psicomanager` → `psicomanager` | infra |

## 4. Riscos e contramedidas

- **`DATABASE_URL` injetada pelo sandbox** (vence `--env-file`): `run-api.sh` exporta
  explicitamente a URL do PostgreSQL embutido. Sem isso a API apontaria para o SQLite do template.
- **Banco dev com checksum de migração divergente** (rascunho pré-commit aplicado na sessão 1):
  guard do migrador agiu corretamente; banco dev é descartável → reset e migração do zero.
  Registrado como deslize de processo (aplicar migração rascunho antes da formatação final).
- **tsx watch em restart** segura a porta 3000 por até ~5s (force-kill) e perde stdout do filho
  moribundo: fenômeno só de desenvolvimento; **shutdown por SIGTERM medido em ~500ms** no processo
  real (`node`/`tsx` boot fresco), que é o que importa em produção. Em caso de dúvida após
  edições, reiniciar via `run-api.sh` em vez de confiar no hot reload.
- **Token GitHub em chat**: fine-grained, repo único, escopo Contents:write, curto prazo, uso
  efêmero sem persistir em `git config`; alternativa sem token via `git bundle` documentada.

## 5. Testes / validação executados

- Pipeline completo no sandbox: `format:check` ✓ · `lint` ✓ · `typecheck` ✓ · `test:unit` (39) ✓ ·
  `arch` (89 módulos, 0 violações) ✓ · `test` — **81 testes** (39 unit + 42 integração c/ PG real) ✓ ·
  `build` ✓.
- Migrações do zero revalidadas (4 migrações, estado consistente).
- Smoke test HTTP real pela porta 3000: `register` 201 → `login` 200 (cookies HttpOnly) →
  `/v1/auth/me` 200 autenticado / 401 sem cookie → `password/forgot` 202 → outbox 100% `PUBLISHED`
  → notificação `SENT` → e-mail mascarado no log (`email.console`) → `logout` 204 → `/me` 401.
- Preview-check do painel: `{"status":"ready"}`.

## 6. Critérios de conclusão

- [x] API executando no sandbox com preview funcional (porta 3000).
- [x] Pipeline de qualidade 100% verde no sandbox.
- [x] Fluxo transversal completo validado por HTTP real.
- [x] Runbook GitHub privado pronto; repositório local limpo, auditado e pronto para push.
- [x] **Interface de envio na página de status** (adição da sessão 2 p2, commit `99205f9`):
      `POST /sandbox/github/push` + `GET /sandbox/github/status`, credencial 100% efêmera
      (credential helper 0700 em tmpdir removido no finally; nunca em argv/env/config/log;
      sanitização; verificação ls-remote pós-push); 14 testes novos (95 total); auditoria
      forense sem exposições; desligável — rotas nem registradas sem `SANDBOX_TOOLS_ENABLED`.
- [ ] **Push efetivo** — pendente do usuário: criar repo privado vazio + PAT fine-grained e
      enviar pela interface no preview (a chave não passa pelo chat).

## 7. Adendo (sessão 2 p2): incidente P-11 e recuperação

Recycle do sandbox (~04:37) perdeu `.git` interno, parte dos fontes, `node_modules`, `~/.cache`,
dirs vazios do PostgreSQL e `apps/api/.env`. Recuperação sem perdas: histórico restaurado do
`download/psicomanager.bundle`; arquivos sincronizados de volta; `pnpm install` refeito; dirs do
PG recriados (sync não preserva dirs vazios) com dados intactos; `.env` reescrito. Mitigações
permanentes: `scripts/refresh-bundle.sh` após cada marco, `pnpm.sh` auto-corretivo (cache
corepack fora do keep), `PGPORT` exportada no `setup-postgres.sh`. O push para o GitHub eliminará
essa fragilidade (fonte da verdade externa ao sandbox).
