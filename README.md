# Serena

Plataforma web para gerenciamento de atendimentos psicológicos (compra de pacote → pagamento → crédito → agendamento → atendimento).

> Renomeado de **PsicoManager** para **Serena** em 2026-12-10 (o nome anterior já existia como
> produto) — ver [`docs/plans/2026-12-10-renomeio-serena.md`](docs/plans/2026-12-10-renomeio-serena.md).

Plano completo: `PsicoManager_Plano_de_Desenvolvimento.md` (documento-fonte do cliente, nome original mantido). Estado e continuidade: [`docs/PROJECT.md`](docs/PROJECT.md). Decisões: `docs/adr/`.

## Estado

**Fase 0 — Fundação:** concluída e validada. **Fase 1 — Identidade e cadastros:** em andamento
(F1.1 `identity`, F1.2 verificação de e-mail e F1.3 2FA TOTP entregues; ver `docs/plans/`).

## Começando

```bash
pnpm install
docker compose up -d db                     # PostgreSQL 16 (+ banco serena_test)
cp .env.example apps/api/.env
pnpm --filter @serena/api migrate     # aplica migrações de todos os módulos, em ordem global
pnpm --filter @serena/api dev         # http://localhost:3000/healthz
# `dev` e `migrate` carregam apps/api/.env automaticamente (--env-file-if-exists);
# variáveis já presentes no ambiente têm precedência sobre o arquivo.
```

Testar a autenticação (F1.1–F1.3):

```bash
curl -i -X POST localhost:3000/v1/auth/register -H 'content-type: application/json' \
  -d '{"name":"Paciente Teste","email":"voce@exemplo.com","password":"uma-senha-bem-longa"}'
# login → cookies HttpOnly; /v1/auth/me; /v1/auth/password/forgot → e-mail (EMAIL_DRIVER=console registra no log, mascarado)
# 2FA: /v1/auth/2fa/setup → secret+QR → /v1/auth/2fa/activate → login passa a exigir /v1/auth/2fa/challenge
```

## Qualidade (o mesmo que roda no CI)

```bash
export TEST_DATABASE_URL=postgres://serena:serena@localhost:5432/serena_test
pnpm format:check && pnpm lint && pnpm typecheck
pnpm test:unit      # domínio puro + testes de arquitetura (incluindo negativos)
pnpm arch           # fronteiras de módulo
pnpm test           # unit + integração com PostgreSQL real
pnpm build
```

## Estrutura

`apps/api/src/modules/<módulo>` (cada um com `README.md`, `public-api.ts`, `domain/ application/ infrastructure/ interface/`),
`apps/api/src/platform` (composition root: config, jobs, HTTP), `docs/` (ADRs, planos, registro do projeto).
