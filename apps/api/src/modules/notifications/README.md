# notifications

**Responsabilidade:** transformar eventos de domínio em mensagens, entregá-las com retentativa e sem bloquear operações.
**Spec:** §10.
**Estado:** infraestrutura da Fase 0 (fila `notifications`, dedupe, backoff, canal de e-mail). Templates e o mapa
evento→destinatário da spec §10 entram nas Fases 2–5.
**Contrato público:** `NotificationChannel` (porta), `EnqueueNotification`, `SendDueNotifications`.
**Invariantes:** conteúdo neutro (sem dado clínico); envio fora de transação de negócio; `dedupe_key` único.
**Depende de:** `shared-kernel` (na Fase 1+: `identity` para resolver contato).
**Tabelas (schema `notifications`):** `notifications`.
**Como testar:** `pnpm test`; novo canal ⇒ rodar `__tests__/notification-channel.contract.ts`.
