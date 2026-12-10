# PsicoManager

Plataforma web para gerenciamento de atendimentos psicológicos (compra de pacote → pagamento → crédito → agendamento → atendimento).
Plano completo: `PsicoManager_Plano_de_Desenvolvimento.md`. Estado e continuidade: [`docs/PROJECT.md`](docs/PROJECT.md). Decisões: `docs/adr/`.

## Estado

**Fase 0 — Fundação:** concluída e validada. **Fase 1 — Identidade e cadastros:** em andamento
(F1.1 `identity` entregue; ver `docs/plans/2026-12-10-fase1-identity.md`).

## Começando

```bash
pnpm install
docker compose up -d db                     # PostgreSQL 16 (+ banco psicomanager_test)
cp .env.example apps/api/.env
pnpm --filter @psicomanager/api migrate     # aplica migrações de todos os módulos, em ordem global
pnpm --filter @psicomanager/api dev         # http://localhost:3000/healthz
# `dev` e `migrate` carregam apps/api/.env automaticamente (--env-file-if-exists);
# variáveis já presentes no ambiente têm precedência sobre o arquivo.
```

Testar a autenticação (F1.1):

```bash
curl -i -X POST localhost:3000/v1/auth/register -H 'content-type: application/json' \
  -d '{"name":"Paciente Teste","email":"voce@exemplo.com","password":"uma-senha-bem-longa"}'
# login → cookies HttpOnly; /v1/auth/me; /v1/auth/password/forgot → e-mail (EMAIL_DRIVER=console registra no log, mascarado)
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
`apps/api/src/platform` (composition root: config, jobs, HTTP), `docs/` (ADRs, planos, registro do projeto).
