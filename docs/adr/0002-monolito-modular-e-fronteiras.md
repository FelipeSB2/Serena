# ADR 0002 — Monólito modular e regras de fronteira

- **Status:** aceito
- **Data:** 2026-12-09
- **Módulos afetados:** todos

## Contexto

Princípios P1–P4 do plano: um deployável, módulos com responsabilidade única, dependências para dentro e contrato público explícito.

## Decisão

Cada módulo em `apps/api/src/modules/<nome>` com `domain/`, `application/`, `infrastructure/`, `interface/`, `public-api.ts` e README. As regras (seção 3.3 do plano) são verificadas por `dependency-cruiser` em todo PR (`pnpm arch`) e **testadas por testes negativos** (`src/__tests__/architecture.unit.test.ts` planta violações e exige que o verificador falhe):

- `domain` não importa application/infrastructure/interface nem frameworks/drivers.
- `application` não importa infrastructure/interface nem Nest/pg.
- Módulo A só importa módulo B via `B/public-api.ts`.
- Módulos não importam `platform/` nem o composition root; o grafo é acíclico.
- `shared-kernel` não depende de nenhum módulo.

`src/platform/` (M17) e `app.module.ts` formam o composition root: são os únicos que conhecem todos os módulos.

## Consequências

Violações quebram o CI. O custo é um pouco de boilerplate (`public-api.ts`, factories no `*.module.ts`).
