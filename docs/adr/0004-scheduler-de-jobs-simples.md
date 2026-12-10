# ADR 0004 — Scheduler de jobs simples na Fase 0 (pg-boss adiado)

- **Status:** aceito (revisar na Fase 2/4)
- **Data:** 2026-12-09
- **Módulos afetados:** platform, notifications

## Contexto

O plano recomenda `pg-boss`. Na Fase 0 só existem dois jobs de polling (despachante do outbox e envio de notificações), ambos já seguros para múltiplos processos (`SKIP LOCKED`, idempotentes).

## Decisão

`JobRegistry` (porta, no shared-kernel) + `JobScheduler` (setTimeout encadeado, sem sobreposição, parada graciosa). Módulos registram seus jobs; o scheduler os executa. Adotar `pg-boss` quando surgirem jobs agendados por horário/cron (expiração de créditos, reconciliação do ledger — Fases 2 e 4), mantendo a mesma interface `JobDefinition`.

## Consequências

Menos uma dependência agora; a troca é localizada em `platform/jobs`. Jobs cron exigirão decisão de liderança/lock (advisory lock ou pg-boss).
