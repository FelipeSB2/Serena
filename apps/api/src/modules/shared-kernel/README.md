# shared-kernel

**Responsabilidade:** blocos técnicos reutilizáveis. NÃO contém regra de negócio; mudanças exigem ADR.
**Conteúdo:** `Money`, `Clock`/`FixedClock`, `IdGenerator` (UUIDv7), `DomainError`/`Result`, `TransactionManager` (Unit of Work),
`EventPublisher` + Outbox + `OutboxDispatcher`, `IdempotencyService`, migrador SQL, `Logger`.
**Invariantes:** `Money` nunca usa ponto flutuante; `Clock` é a única fonte de "agora" (ESLint proíbe `new Date()`/`Date.now()`).
**Eventos:** o outbox é o mecanismo; nomes são versionados (`Nome.v1`).
**Depende de:** nada.
**Tabelas (schema `platform`):** `outbox`, `processed_events`, `idempotency_keys`, `schema_migrations`.
**Como testar:** `pnpm test:unit` (puro) e `pnpm test` (integração com PostgreSQL real).
