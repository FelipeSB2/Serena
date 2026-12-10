# ADR 0003 — Transações, Outbox e idempotência

- **Status:** aceito
- **Data:** 2026-12-09
- **Módulos afetados:** shared-kernel e todo módulo que publica/consome eventos

## Contexto

P8/P9: efeitos colaterais (e-mail, ativação de pacote, auditoria) não podem bloquear nem corromper a operação principal; repetir uma operação nunca duplica o efeito.

## Decisão

- **Unit of Work** (`TransactionManager`) com a transação propagada por `AsyncLocalStorage`; chamadas aninhadas participam da transação corrente. Nenhuma chamada externa dentro da transação.
- **Outbox transacional:** `EventPublisher.publish` grava em `platform.outbox` na transação corrente e **falha fora de transação**. Eventos têm nome versionado (`Nome.v1`) e UUIDv7.
- **Dispatcher:** um evento por transação, `FOR UPDATE SKIP LOCKED` (vários workers), consumidores idempotentes por `(event_id, handler)` em `platform.processed_events`, executados na mesma transação que marca o evento `PUBLISHED`. Falha ⇒ rollback do evento, backoff exponencial e `DEAD` após N tentativas. Consumidores só fazem trabalho de banco; efeitos externos viram linhas em tabelas próprias (ex.: `notifications`) enviadas por jobs.
- **Idempotency-Key** de API: a reserva da chave e o comando rodam na mesma transação; concorrentes aguardam o primeiro e recebem a mesma resposta; falha libera a chave.
- **Notificações:** envio fora de transação (claim com visibility timeout → enviar → registrar), `dedupe_key` único, `idempotencyKey` repassada ao provedor.

## Consequências

Entrega _at-least-once_ com efeito único. Atraso do outbox é uma métrica a monitorar (alerta > 5 min, Fase 6). `processed_events` cresce: job de retenção na Fase 6.
