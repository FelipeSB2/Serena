# Fase 5 — Notificações completo (M11: lembretes, preferências e mapa da spec §10)

> Plano-fonte: `upload/PsicoManager_Plano_de_Desenvolvimento.md` §7 (M11), §9.6 (job complementar), §10 (endpoint de preferências), §12 (conteúdo neutro), §15 (linha 5), §18 **D-12**.
> Registro central: `docs/PROJECT.md` §1 (linha "5–6"). Audit (M12) e dashboard (M13) já entregues na Fase 4 — o que resta da linha 5 do §15 é **`notifications` completo**.

## 0. Objetivo e critério de saída

Cada notificação do mapa M11 (spec §10) tem handler, template neutro e teste; **lembretes** são criados com `send_at` no agendamento e **cancelados** em cancelamento/remarcação (D-12: antecedência padrão 24 h configurável; paciente pode desativar lembretes, **não** as transacionais); profissional recebe os avisos operacionais (novo agendamento, cancelamento, remarcação, pacote adquirido, pagamento confirmado, pacote perto de vencer, paciente sem créditos). E2E: paciente desativa lembretes no perfil e a preferência persiste. Teste de cobertura tabela-driven prova que **todas as linhas do mapa M11 estão cabladas**.

## 1. Ordem de implementação (dependências)

1. **F5.1 lembretes + preferências (migração 0021)** — motor de `send_at` (a infra de `claimDue` já filtra `send_at <= now` desde a Fase 0); estado `CANCELLED`; `ScheduleAppointmentReminder`/`CancelAppointmentReminder` por `dedupe_key` com prefixo; `NotificationPreference` + `GET/PATCH /v1/notifications/preferences` (D-12).
2. **F5.2 mapa completo da spec §10** — lado profissional (7 avisos) + lado paciente faltante (saldo reduzido no fechamento, pacote perto de vencer) + job `purchases.warn-active-near-expiry` (§9.6 passo 5) + evento `PatientOutOfCredits` no agendamento frustrado por saldo.
3. **F5.3 web + E2E** — cartão "Notificações" no perfil do `/app` com toggle de lembretes; contracts + OpenAPI; E2E `notifications-preferences`.

## 2. Modelagem (F5.1, migração 0021)

- `notifications.preferences`: `patient_id` uuid PK · `reminders_enabled` boolean NOT NULL DEFAULT true (D-12: **só** lembretes são desativáveis; transacionais nunca) · `updated_at` timestamptz · `updated_by` text. Sem linha = default `true` (sem migração retroativa de pacientes existentes).
- `notifications.notifications`: CHECK de `status` ganha `'CANCELLED'` (drop + re-add da constraint — expand; linhas SENT/DEAD intocadas).
- **Dedupe do lembrete**: `apt-reminder:${appointmentId}:${startsAt}` — remarcação cancela por **prefixo** `apt-reminder:${appointmentId}:` e agenda a nova com outro sufixo (a UNIQUE de `dedupe_key` exigiria sufixo distinto de qualquer linha já cancelada — por isso o sufixo é o horário).
- Cancelamento atinge **apenas `PENDING`** (`SENDING` pode estar em voo — não perseguir; documentado).

## 3. Motor de lembretes (§7 M11, D-12)

- `ScheduleAppointmentReminder` (consome `AppointmentBooked.v1`): consulta preferência do paciente (repo local); `remindersEnabled=false` ⇒ no-op. `sendAt = startsAt − lead`; se `startsAt − lead <= now` (agendou dentro da janela — ex.: sessão em 3 h) ⇒ **no-op** (o e-mail de confirmação já avisou; evitar duplo e-mail instantâneo). `lead` = config `REMINDER_LEAD_HOURS` (default 24, D-12 "configurável").
- `CancelAppointmentReminder` (consome `AppointmentCancelled.v1` e `AppointmentAwaitingReschedule.v1`): `cancelPendingByDedupePrefix('apt-reminder:${appointmentId}:')`.
- `RescheduleAppointmentReminder` (consome `AppointmentRescheduled.v1`): cancela o antigo e agenda o do novo horário (mesma regra de janela/preferência).
- Preferências: `GET /v1/notifications/preferences` (PATIENT; devolve default `true` sem linha) e `PATCH` aceita **somente** `{ remindersEnabled: boolean }` — campos futuros (canais, opt-ins V2) entram por expand.
- Envio: nada novo — o job `notifications.send-due` existente já respeita `send_at` (claim `WHERE send_at <= now`).

## 4. Mapa evento → destinatário → template (F5.2, spec §10/M11)

Linha a linha do §7 M11 (✅ = já existe desde F2.4/F3.4; ➕ = novo aqui):

| Destinatário | Notificação (spec)                                                                                | Evento                                             | Template                                          |
| ------------ | ------------------------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------------------------------------- |
| Paciente     | agendamento confirmado ✅                                                                         | `AppointmentBooked.v1`                             | `scheduling.appointment-confirmed`                |
| Paciente     | **lembrete** ➕                                                                                   | `AppointmentBooked.v1` (send_at)                   | `scheduling.appointment-reminder`                 |
| Paciente     | cancelamento ✅                                                                                   | `AppointmentCancelled.v1`                          | `scheduling.appointment-cancelled`                |
| Paciente     | remarcação ✅                                                                                     | `AppointmentRescheduled.v1`                        | `scheduling.appointment-rescheduled`              |
| Paciente     | pagamento confirmado ✅                                                                           | `PurchaseActivated.v1`                             | `purchases.payment-confirmed`                     |
| Paciente     | créditos liberados ✅ (coberto pelo desfecho no e-mail de cancelamento/aguardando — decisão F3.4) | —                                                  | —                                                 |
| Paciente     | **saldo reduzido** ➕                                                                             | `AppointmentCompleted.v1` / `AppointmentNoShow.v1` | `scheduling.appointment-outcome`                  |
| Paciente     | **expiração próxima (pacote ativo)** ➕                                                           | `PackageNearExpiry.v1`                             | `purchases.credits-near-expiry`                   |
| Profissional | **novo agendamento** ➕                                                                           | `AppointmentBooked.v1`                             | `scheduling.professional.appointment-booked`      |
| Profissional | **cancelamento** ➕                                                                               | `AppointmentCancelled.v1`                          | `scheduling.professional.appointment-cancelled`   |
| Profissional | **remarcação** ➕                                                                                 | `AppointmentRescheduled.v1`                        | `scheduling.professional.appointment-rescheduled` |
| Profissional | **pacote adquirido + pagamento pendente** ➕                                                      | `PurchaseRequested.v1`                             | `purchases.professional.requested`                |
| Profissional | **pagamento confirmado** ➕                                                                       | `PurchaseActivated.v1`                             | `purchases.professional.activated`                |
| Profissional | **pacote perto de vencer** ➕                                                                     | `PackageNearExpiry.v1`                             | `purchases.professional.package-near-expiry`      |
| Profissional | **paciente sem créditos** ➕                                                                      | `PatientOutOfCredits.v1`                           | `scheduling.professional.patient-out-of-credits`  |

- **Portas novas** (mesma disciplina ADR-0005 §7 — implementações injetadas pelo composition root): `ProfessionalContactDirectory` (`professionalId → e-mail` via professionals.user_id + identity) e `PatientNameDirectory` (`patientId → nome de exibição` — e-mails à profissional precisam identificar o paciente; nome não é dado clínico).
- **`PackageNearExpiry.v1`** (§9.6 passo 5): job `purchases.warn-active-near-expiry` (registro no `JobRegistry`) varre compras `ACTIVE` com `expiresAt` em até `NEAR_EXPIRY_LEAD_DAYS` (default 7) via novo repo `findActiveExpiring(upto, limit)`; emite o evento; **idempotência no enqueue** (`near-expiry:${purchaseId}` / `near-expiry-prof:${purchaseId}`) — reemissão diária do evento é inócua (dedupe barra o segundo e-mail) e evita coluna marcadora; trade-off registrado.
- **`PatientOutOfCredits.v1`**: `BookAppointment` com `origin=PATIENT` que falha por `NO_CREDITS` publica o evento **após o rollback** (tx própria) e repropaga o erro — a profissional fica sabendo que o paciente tentou agendar e não tinha saldo (gatilho ação, não scan diário — scan alertaria pacientes que simplesmente nunca compraram). Dedupe do e-mail `out-of-credits:${patientId}:${YYYY-MM-DD}` (máx. 1/dia por paciente).
- Conteúdo **neutro** em todos os novos (§12): nome do paciente só nos e-mails da profissional; nos do paciente, horário/pacote/datas; nada clínico.

## 5. Testes críticos (§11)

- **unit**: `sendAt = startsAt − lead` com `FixedClock`; dentro da janela ⇒ no-op; preferência off ⇒ no-op; prefixo de cancelamento não alcança lembrete de outro agendamento; templates novos renderizam pt-BR sem `undefined`.
- **int (PG real)**: book → notificação de lembrete `PENDING` com `send_at` correto; cancelar → `CANCELLED`; remarcar → antigo `CANCELLED` + novo `PENDING` no novo horário; `PATCH preferences {remindersEnabled:false}` → novo book não gera lembrete (transacionais continuam); `GET` devolve default sem linha; endpoints de preferência exigem papel PATIENT.
- **int (mapa)**: teste tabela-driven das 15 linhas do §4 — para cada linha, evento publicado ⇒ notificação enfileirada com o template esperado (prova "pronto quando" do M11).
- **int (jobs)**: compra ACTIVE com `expiresAt` em 5 dias → job → 2 notificações (paciente + profissional), reexecução do job não duplica; `NO_CREDITS` em book de paciente → evento + e-mail da profissional; segunda tentativa no mesmo dia não duplica.
- **E2E (F5.3)**: paciente entra no perfil → desativa lembretes → recarrega e a preferência persiste (toggle reflete o `GET`).

## 6. Fora deste plano (registrado para não inflar)

- Job de **fechamento automático** de sessões vencidas, `privacy` (M14) e hardening §15.1: Fase 6.
- Canal WhatsApp e preferências por canal (V2, §15.4).
- Rate limiting de agendamento e retenção do outbox: dívidas existentes (PROJECT.md §3).
- Feed de notificações no `/app` (ler e-mails pelo app): a spec §2.1 não exige no MVP.

## 7. Commits previstos (pipeline 100% verde antes de cada)

1. `docs: plano da Fase 5 — notifications completo (lembretes D-12, preferências e mapa §10)`
2. `feat(notifications): F5.1 — lembretes com send_at, cancelamento por dedupe e preferências`
3. `feat(notifications): F5.2 — mapa completo da spec §10 (profissional, saldo e vencimento)`
4. `feat(web): F5.3 — preferências de notificação no perfil do /app + E2E`
