# Plano — Fase 2: Aquisição, pagamento e créditos (M05 + M06 + M07)

> **Fonte:** plano de desenvolvimento §15.1 (Fase 2), §7 (M05/M06/M07), §9.1 (fluxo
> compra → pagamento → crédito) e §18 (decisões D-03, D-04 e D-13, todas com fase
> limite = 2 e recomendação adotada abaixo).
> **Estado:** aprovado para execução — este documento guia os ciclos seguintes.

## 0. Objetivo e critério de saída (§15.1)

Fluxo completo **compra → confirmação manual → créditos**, com as propriedades:

- dupla confirmação concorrente de pagamento = **exatamente 1 concessão** de créditos;
- _snapshot_ imutável das condições comerciais no momento da compra;
- propriedades do ledger verde (append-only, conservação, idempotência);
- tela de pagamentos do `web-admin` deixa de ser empty-state (vira real).

## 1. Decisões em aberto resolvidas (§18 — obrigatórias antes da Fase 2)

| ID   | Decisão adotada (recomendação do plano, mantida)                                                                                                                                                                                                                                               |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D-03 | Créditos modelados em **lotes** (`credit_lots`) com validade própria; devolução tardia cria **lote de carência** (7 dias, configurável por profissional). A carência vira regra de dados, não caso especial.                                                                                   |
| D-04 | Estorno total só se **nenhum** crédito foi reservado/consumido; senão estorno **parcial** com lançamentos `REVERSE` apenas dos créditos disponíveis; **nunca** saldo negativo. (Na Fase 2 ainda não existe reserva — `reserve` chega com a Fase 3 — portanto a guard fica no design desde já.) |
| D-13 | Compra pendente de pagamento **expira automaticamente após 7 dias** (configurável), com aviso prévio ao paciente. Job idempotente `ExpireDuePurchases` + evento `PurchaseExpired`.                                                                                                             |

## 2. Ordem de implementação (dependências do §7)

`purchases` depende de `catalog`+`patients`+`payments`+`credits`; `payments` e
`credits` dependem apenas de `professionals` (prontos). Logo:

1. **M06 `payments`** — entidades, estados, `ManualProvider`, endpoints. Sem eventos
   consumidos; emite `PaymentConfirmed` etc. pelo outbox.
2. **M07 `credits`** — lotes, ledger append-only, `grant`/`getBalance`/`getHistory`/
   `manualAdjust` + job `expireDue`. `reserve`/`release`/`consume` ficam **para a
   Fase 3** (agendamento), mas o schema e as guardas de conservação nascem agora.
3. **M05 `purchases`** — `RequestPurchase` (snapshot + aceite dos termos), reação
   idempotente a `PaymentConfirmed` (ativa + `credits.grant` com
   `idempotency_key = purchase_id`), `HandleRefund` (D-04), job D-13.
4. **`notifications`** — templates de pagamento: `payment_instructions` (ao criar),
   `payment_confirmed` (paciente), `purchase_pending_expiry_warning` (D-13) e
   `purchase_expired`.
5. **Web + E2E** — `/admin/pagamentos` real (lista, filtro, confirmar/rejeitar com
   motivo); `/app` fluxo de compra (detalhe do pacote → termos exibidos e aceitos →
   instruções de pagamento → status `PENDING_PAYMENT`); specs Playwright do fluxo
   completo.

## 3. Modelagem de dados (um schema por módulo, §8.1)

### `payments` (schema `payments`, migração `0012`)

- `payments`: `id`, `tenant_id`, `patient_id`, `reference_type` ('purchase'),
  `reference_id`, `amount_cents`, `currency`, `method`, `status`
  (`PENDING`→`CONFIRMED|REJECTED|CANCELLED`; `CONFIRMED`→`REFUNDED`),
  `instructions`, `external_id`, `requested_at`, `confirmed_at`, `confirmed_by`,
  `rejected_reason`. `payment_id` guarda **o valor efetivamente contratado**.
- Guardas: transição condicional `UPDATE … WHERE status='PENDING'` (a 2ª confirmação
  concorrente não vira evento — no-op); `UNIQUE(reference_type, reference_id, kind)`
  onde `kind` distingue a cobrança da compra de eventuais estornos parciais.

### `credits` (schema `credits`, migração `0013`)

- `credit_lots`: `id`, `tenant_id`, `patient_id`, `purchase_id` (nullable),
  `origin` (`PURCHASE`|`GRACE_RETURN`|`BONUS`|`ADJUSTMENT`), `total`,
  `available`, `reserved`, `consumed`, `expired`, `expires_at`.
- `ledger_entries` (**append-only**; sem UPDATE/DELETE — revogado por trigger):
  `id`, `occurred_at`, `tenant_id`, `patient_id`, `lot_id`, `operation`
  (`GRANT`|`RESERVE`|`RELEASE`|`CONSUME`|`EXPIRE`|`GRACE_RETURN`|`ADJUST`|`REVERSE`),
  `quantity`, `reason`, `actor`, `appointment_id` (nullable), **`idempotency_key`
  `UNIQUE`**.
- Guardas no banco: contadores ≥ 0; `available+reserved+consumed+expired = total`
  (trigger de conservação); concorrência via
  `UPDATE … SET available=available-1 WHERE id=? AND available>0`.

### `purchases` (schema `purchases`, migração `0014`)

- `purchases`: `id`, `tenant_id`, `patient_id`, `template_id`,
  **`terms_snapshot`** (jsonb imutável: nome, sessões, duração, valor, validade,
  regra de carência), `terms_accepted_at`, `status`
  (`PENDING_PAYMENT`→`ACTIVE`→(`EXHAUSTED`|`EXPIRED`); `PENDING_PAYMENT`→`CANCELLED|REJECTED`;
  `ACTIVE`→`REFUNDED`), `activated_at`, `expires_at` (= confirmação + validade do
  snapshot).
- Paciente inativo não compra (validação de domínio reutilizando M03).

## 4. Fluxo §9.1 com as garantias de idempotência

1. `POST /patients/me/purchases` (paciente) → valida terms exibidos e aceitos →
   grava snapshot → cria `Payment` (M06) na **mesma transação** →
   `PurchaseRequested` + `PaymentCreated` no outbox.
2. Psicóloga `POST /admin/payments/:id/confirm` → `UPDATE condicional` → emite
   `PaymentConfirmed` na mesma transação (2ª confirmação = no-op silencioso).
3. Dispatcher entrega a `purchases` (handler idempotente por
   `processed_events`): ativa compra (`expires_at`), chama `credits.grant`
   (idempotency key `grant:<purchase_id>`) → `CreditsGranted`.
4. `notifications` recebe `payment_confirmed` e `credits granted` (um e-mail
   consolidado ao paciente).
5. `HandleRefund` (D-04): estorno total exige zero reservado/consumido; parcial
   lança `REVERSE` só nos disponíveis; nunca negativo (a guard do UPDATE condicional
   garante).

## 5. Estratégia de testes (§12)

- **Unit:** máquinas de estado (payments/purchases); conservação de lotes;
  `expires_at = confirmação + validade`; D-04 guard.
- **Integração (API + PG real):** fluxo completo §9.1; **N confirmações paralelas
  do mesmo pagamento → exatamente 1 concessão** (race real com `Promise.all`);
  idempotência do handler de `PaymentConfirmed` (reentrega do evento);
  alterar o template depois da compra **não** muda o snapshot nem o valor pago;
  job D-13 idempotente (rodar 2× = mesmo resultado).
- **Arquitetura:** regras de dependência dos 3 módulos novos no
  `architecture.unit.test.ts` (como M01–M04).
- **E2E (Playwright):** paciente compra → psicóloga confirma no `/admin/pagamentos`
  → paciente vê saldo; spec de race de dupla confirmação via UI é coberta na API
  (race por UI não é determinístico — a UI testa o caminho feliz + estados visíveis).

## 6. Fora deste plano (registrado para não inflar)

- `reserve`/`release`/`consume` de créditos (Fase 3, scheduling) — apenas o schema
  e as guardas nascem agora.
- Carência completa com devolução tardia real (Fase 4; D-03 já modelado).
- Rate limit por IP, limpeza de outbox (Fase 6, kanban "dívidas menores").
- Webhooks de provider (V2); só o `ManualProvider`.

## 7. Commits previstos (um por módulo, pipeline 100% verde antes de cada)

1. `feat(payments): F2.1 — M06 pagamentos com provider manual`
2. `feat(credits): F2.2 — M07 lotes e ledger append-only`
3. `feat(purchases): F2.3 — M05 snapshot de termos e ativação idempotente`
4. `feat(notifications): F2.4 — templates de pagamento e aviso de expiração`
5. `feat(web): F2.5 — fluxo de compra no /app e pagamentos reais no /admin + E2E`
