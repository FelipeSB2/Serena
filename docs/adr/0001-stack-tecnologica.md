# ADR 0001 — Stack tecnológica

- **Status:** aceito
- **Data:** 2026-12-09
- **Módulos afetados:** todos

## Contexto

O plano (seção 4) recomenda TypeScript + NestJS + PostgreSQL. A arquitetura independe da stack, mas a Fase 0 precisa de uma escolha concreta.

## Decisão

TypeScript (strict) em Node.js 22, NestJS (apenas no composition root e na camada `interface`), PostgreSQL 16 com SQL explícito (`pg`) e migrações versionadas, Zod para validação, pino para logs, Vitest + fast-check para testes, dependency-cruiser para testes de arquitetura, pnpm workspaces.

Desvios deliberados em relação à recomendação do plano:

1. **Sem Drizzle/Kysely na Fase 0.** O `shared-kernel` usa `pg` direto atrás da porta `Database`. A escolha do query builder fica para a Fase 1, quando houver repositórios de negócio; a porta isola a decisão.
2. **TypeScript fixado em 6.x** (`^6`). O TypeScript 7.0 ainda não é suportado por `dependency-cruiser` nem por `typescript-eslint`; com ele, o teste de arquitetura rodava "verde" sem analisar nenhum arquivo. Reavaliar quando ambos suportarem >= 7.1.
3. **Decoradores do Nest sem `emitDecoratorMetadata`.** Toda injeção usa `@Inject(TOKEN)` ou factories explícitas — assim `tsx`/`esbuild`/Vitest funcionam sem plugin SWC, e `domain`/`application` não dependem do container.
4. **Postgres como serviço no CI** em vez de Testcontainers (equivalente para o objetivo: banco real, nunca mock). Trocar é local ao `test/global-setup.ts`.

## Alternativas consideradas

1. Prisma — constraints avançadas (`EXCLUDE`, RLS) exigem SQL cru de qualquer forma.
2. Fastify puro + DI manual — viável, mas Nest dá módulos/DI/ciclo de vida prontos para o desenho modular.

## Consequências

Positivas: SQL explícito, poucas dependências, tooling de arquitetura funcional. Negativas: sem query builder tipado até a Fase 1; versões de ferramentas precisam de atenção (TS 6).
