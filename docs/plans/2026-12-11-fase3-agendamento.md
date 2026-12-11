# Fase 3 — Agendamento (M08 availability, M09 scheduling, M10 cancellation-policy)

> Plano-fonte: `upload/PsicoManager_Plano_de_Desenvolvimento.md` §7 (M08–M10), §8.2, §9.2–9.5, §10.
> Decisões da seção §18 aplicadas: **D-01** (duração vem do pacote/snapshot; disponibilidade define só a grade), **D-05** (profissional ignora antecedência/grade com override explícito, mas NUNCA conflito nem falta de crédito), **D-07** (bloqueio sobre agendamentos existentes lista conflitos e exige resolução).

## 0. Objetivo e critério de saída

Paciente e psicóloga agendam sessões usando créditos reais, sem conflito de horário e sem perder crédito em falha; cancelamento segue a política versionada com desfecho de crédito correto (RETURN/CONSUME); a UI mostra a mesma decisão do servidor (`cancellation-preview`). E2E "paciente agenda" e "psicóloga agenda por paciente" verdes; corrida real de 50 reservas no mesmo slot → exatamente 1.

## 1. Ordem de implementação (dependências do §7)

1. **F3.1 `availability` (M08, migração 0017)** — regras semanais, time-off, bloqueios, settings; `generateSlots`/`isWithinAvailability` de domínio puro (recebe `busyIntervals` por parâmetro — sem dependência cíclica); endpoints `GET/PUT /v1/availability/rules`, `GET/PUT /v1/availability/settings`, `POST /v1/availability/time-off`, `POST /v1/availability/blocks`, `GET /v1/availability/slots?date=…` (grade por dia p/ agendar).
2. **F3.2 `cancellation-policy` (M10, migração 0018)** — política versionada por profissional (defaults: janela 24 h; tardio=falta=consumir; pela profissional=devolver); `evaluate` puro com bordas (23 h 59 / 24 h 00 / 24 h 01 — "exatamente 24 h conta como dentro"); `previewOutcome` para a UI; `GET/PUT /v1/cancellation-policy`.
3. **F3.3 `scheduling` (M09, migração 0019)** — módulo crítico: `appointments` + `appointment_history`; **`EXCLUDE USING gist (professional_id WITH =, blocked_range WITH &&) WHERE status='SCHEDULED'`** (btree_gist já requerido em 8.2); algoritmo §9.2 (BEGIN → `credits.reserve` → INSERT → outbox → COMMIT; `23P01` ⇒ rollback com crédito de volta + 409 SLOT_TAKEN); estados §9.5 + `AWAITING_RESCHEDULE`; remarcação §9.3 (UPDATE condicional, EXCLUDE garante slot, crédito NÃO movimentado); cancelamento §9.4 (evaluate → release|consume + carência se lote expirado); `AdminCorrectStatus` (motivo + compensatórios); endpoints `POST /v1/appointments`, `GET /v1/appointments(/:id)`, `POST /v1/appointments/:id/{reschedule,cancel,complete,no-show}`, `GET /v1/appointments/:id/cancellation-preview`, `GET /v1/agenda`.
4. **F3.4 web + notificações + E2E** — `/app` agenda (calendário já existe: trocar fixtures por `GET /v1/availability/slots` + `POST /v1/appointments`); histórico real; `/admin` agenda Dia/Semana/Mês real (fim da fixture), detalhe com ações (completar/falta/cancelar com preview); templates neutros (confirmação, remarcação, cancelamento com desfecho do crédito); E2E paciente agenda + profissional opera; corrida de concorrência no CI (int).

## 2. Modelagem de dados (um schema por módulo, §8.1)

- `availability` (0017): `weekly_rules` (professional_id, weekday 0–6, start_minute, end_minute — várias linhas modelam almoço), `time_off` (range de datas), `blocks` (range datetime pontual), `settings` (professional_id único: slot_step_min, inter_session_gap_min, min_lead_hours, max_lead_days). Invariantes: fim > início; sem sobreposição por dia; geração determinística com `Clock` fixo.
- `cancellation_policy` (0018): `policies` (professional_id, version, window_hours, late_cancel_outcome, no_show_outcome, admin_cancel_outcome — referência RETURN/CONSUME). A versão aplicada é gravada em CADA decisão (history) — rastreabilidade em disputas.
- `scheduling` (0019): `appointments` (patient_id, credit_lot_id, time_range tstzrange, blocked_range = sessão + gap, status, origin PATIENT|ADMIN, rescheduled_from, created/updated by/at) + `appointment_history` (transition, actor, at, reason, policy_version, credit_outcome). Ledger por transição: idempotency `(appointment_id, state_version, operação)` — ex. `apt_123:v4:RELEASE` (repetir = no-op; §8.2).

## 3. Algoritmo de reserva (§9.2) — pontos não negociáveis

1. Regras puras primeiro (passado, antecedência, paciente ativo, disponibilidade) — fora da transação.
2. `BEGIN` → `credits.reserve` (lote com vencimento mais próximo) → `INSERT appointment` → outbox `AppointmentBooked.v1` → `COMMIT`.
3. `23P01` (exclusion) ⇒ ROLLBACK total (crédito volta junto) ⇒ `409 SLOT_TAKEN`.
4. `Idempotency-Key` obrigatório no POST (como em compras) — reenvio devolve o mesmo agendamento.
5. Remarcação: `UPDATE … WHERE id=… AND status='SCHEDULED'` na MESMA transação do INSERT implícito (EXCLUDE valida o novo horário); crédito não movimentado; histórico + evento.
6. Cancelamento: `evaluate` decide RETURN|CONSUME; release/consume + carência (GRACE_RETURN 7 dias) se lote já expirado; evento com iniciador e desfecho.
7. Admin override (D-05): ignora antecedência/grade COM motivo; NUNCA conflito (EXCLUDE continua valendo) nem sem crédito.

## 4. Testes críticos (§11)

- **availability:** tabela da spec (seg 08–12/14–18, ter 14–20, qua indisponível); bordas de antecedência mín/máx; férias; duração+gap cabendo na janela (D-01).
- **cancellation-policy:** tabela exaustiva iniciador × antecedência × tipo; bordas 23 h 59 / 24 h 00 / 24 h 01; pela profissional nunca penaliza.
- **scheduling:** **50 reservas paralelas no mesmo slot → exatamente 1** (int, PG real); remarcação sem horário livre mantém o original; rollback devolve o crédito (available volta); nenhum estado meio-termo; preview = decisão do servidor (mesma função `evaluate`).
- E2E: paciente agenda (grade real → escolhe → confirmado); psicóloga opera (completar/falta/cancelar com preview).

## 5. Fora deste plano (registrado para não inflar)

- Lembretes (M11 timers) e a API `GET /appointments/pending-closure` completam na Fase 3.4 só o que a UI já consome; o job de fechamento automático fica para Fase 6.
- `audit` (M12) completo, `dashboard` (M13) e relatórios reais: Fase 4–5.
- RLS por tenant (§8.2): já registrado como dívida — defesa em profundidade, não bloqueia.
- Rate limiting de agendamento: dívida menor existente.

## 6. Commits previstos (um por etapa, pipeline 100% verde antes de cada)

1. `feat(availability): F3.1 — regras, time-off, bloqueios e geração de slots`
2. `feat(cancellation-policy): F3.2 — política versionada e evaluate puro com bordas`
3. `feat(scheduling): F3.3 — agendamento atômico com EXCLUDE, remarcação e cancelamento`
4. `feat(web): F3.4 — agenda real no /app e /admin, previews e templates neutros + E2E`
