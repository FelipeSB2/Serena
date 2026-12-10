# notifications

**Responsabilidade:** transformar eventos de domínio em mensagens, entregá-las com retentativa e sem bloquear operações.
**Spec:** §10.
**Estado:** infraestrutura (Fase 0) + primeiro fluxo real (F1.1): `PasswordResetRequested.v1` → e-mail de redefinição.
Templates de negócio restantes da spec §10 entram nas Fases 2–5.
**Contrato público:** `NotificationChannel` (porta), `RecipientDirectory` (porta), `EnqueueNotification`, `SendDueNotifications`, `OnPasswordResetRequested`.
**Invariantes:** conteúdo neutro (sem dado clínico); envio fora de transação de negócio; `dedupe_key` único; e-mails com `send_at` (lembretes) e canceláveis por `dedupe_key`.
**Depende de:** `shared-kernel`. O destinatário é resolvido pela porta `RecipientDirectory`, ligada no composition root à implementação do `identity` (tipagem estrutural — sem dependência de código entre módulos, ADR-0005 §7).
**Tabelas (schema `notifications`):** `notifications`.
**Como testar:** `pnpm test`; novo canal ⇒ rodar `__tests__/notification-channel.contract.ts`.
