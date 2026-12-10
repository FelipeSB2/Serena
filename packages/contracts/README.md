# @serena/contracts

Contratos HTTP das SPAs (`web-patient`, `web-admin`) + fixtures dos módulos das Fases 2–6.

- `src/index.ts` — schemas Zod espelhando os controllers da API (auth, professionals,
  patients, catalog). Quando a API evolui, o schema evolui junto (E2E quebra se divergir).
- `src/client.ts` — `apiFetch` (cookies HttpOnly, problem+json → `ApiError`).
- `src/format.ts` — formatação pt-BR (dinheiro em centavos, datas, grade do calendário).
- `src/fixtures.ts` — dado de demonstração dos módulos ainda não construídos
  (agenda, saldo, histórico, notificações, relatórios). Única fonte de "fake" do front.

Regra de ouro (plano M15/M16): **o cliente não decide política** — os schemas tipam e
validam; nenhuma regra de negócio é duplicada aqui.
