# PsicoManager

Plataforma web para gerenciamento de atendimentos psicológicos (compra de pacote → pagamento → crédito → agendamento → atendimento).
Plano completo: `PsicoManager_Plano_de_Desenvolvimento.md`. Decisões: `docs/adr/`.

## Estado

**Fase 0 — Fundação:** concluída no escopo descrito em `docs/adr/` (ver "Pendências da Fase 0" abaixo).

## Começando

```bash
pnpm install
docker compose up -d db                     # PostgreSQL 16 (+ banco psicomanager_test)
cp .env.example apps/api/.env
export DATABASE_URL=postgres://psico:psico@localhost:5432/psicomanager
pnpm --filter @psicomanager/api migrate     # aplica migrações de todos os módulos, em ordem global
pnpm --filter @psicomanager/api dev         # http://localhost:3000/healthz
```

Testar o _walking skeleton_:

```bash
curl -X POST localhost:3000/v1/_skeleton/probes -H 'content-type: application/json' \
  -H 'idempotency-key: demo-1' -d '{"email":"voce@exemplo.com"}'
# endpoint → módulo → DB → outbox → job → e-mail (EMAIL_DRIVER=console registra no log, mascarado)
```

## Qualidade (o mesmo que roda no CI)

```bash
export TEST_DATABASE_URL=postgres://psico:psico@localhost:5432/psicomanager_test
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test:unit      # domínio puro + testes de arquitetura (incluindo negativos)
pnpm arch           # fronteiras de módulo
pnpm test           # unit + integração com PostgreSQL real
pnpm build
```

## Estrutura

`apps/api/src/modules/<módulo>` (cada um com `README.md`, `public-api.ts`, `domain/ application/ infrastructure/ interface/`),
`apps/api/src/platform` (composition root: config, jobs, HTTP), `docs/` (ADRs, arquitetura, runbooks).

## Pendências da Fase 0

- _Seed_ da profissional (depende de `professionals`, M02 — início da Fase 1).
- Design system base (`packages/ui`) e `packages/contracts` (começam com as telas/contratos da Fase 1).
- Papéis de banco `migrator_role`/`app_role` (necessários quando entrar o ledger imutável, Fase 2).
- Ambiente _staging_ e deploy automático (exigem a infraestrutura de hospedagem).
- `walking-skeleton` é temporário: remover quando houver o primeiro fluxo real de e-mail (recuperação de senha).
