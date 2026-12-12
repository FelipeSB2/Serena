# Fase 4 — Fechamento e política: auditoria, painel e relatórios (M12 audit, M13 dashboard)

> Plano-fonte: `upload/PsicoManager_Plano_de_Desenvolvimento.md` §7 (M12–M13), §12 (dados neutros), §15 (Fase 4 do registro ≡ "Notificações, painel e auditoria" do plano, menos lembretes e fechamento automático — ambos na Fase 6 conforme §15.1).
> Registro central: `docs/PROJECT.md` §1 (linhas "Fase 4–6").

## 0. Objetivo e critério de saída

Toda alteração administrativa responde **"quem, o quê, quando"** em uma trila imutável com verificação de integridade; o `/admin` passa a exibir **indicadores e relatórios reais** (fim das fixtures de Relatórios) com exportação CSV. E2E: após operações administrativas reais, a Auditoria mostra as entradas com ator e motivo; Relatórios mostra números não-nulos do cenário montado.

## 1. Ordem de implementação

1. **F4.1 `audit` (M12, migração 0020)** — trilha imutável.
2. **F4.2 `dashboard` (M13)** — indicadores reais + relatórios + exportação CSV (sem migração: só leitura).
3. **F4.3 web + E2E** — `/admin/relatorios` real (KPIs, série mensal, pendências de fechamento, CSV), `/admin/auditoria` com filtros e verificação de cadeia; fim da `fixtureReport`.

## 2. Modelagem (F4.1, migração 0020)

Schema `audit`, tabela `audit.audit_log`:

- `id` uuidv7 PK · `occurred_at` timestamptz · `professional_id` uuid (tenant) · `actor_kind` ('professional'|'patient'|'system') · `actor_id` uuid NULL · `role` text · `action` código estável (`<módulo>.<entidade>.<verbo>`, ex. `payments.payment.confirmed`) · `entity_type` · `entity_id` · `before`/`after` jsonb **redigidos** (e-mail mascarado; CPF nunca entra; motivos permanecem — são justificativas de negócio) · `request_id` text NULL · `source` ('use-case'|'job') · `prev_hash`/`row_hash` text.
- **Encadeamento por hash** (opcional do plano, adotado): `row_hash = sha256(prev_hash ‖ ocorrido ‖ ator ‖ ação ‖ entidade ‖ before ‖ after ‖ request_id)` sobre JSON canônico; apêndice serializado por `pg_advisory_xact_lock` + leitura da última linha (ordem por `id` uuidv7) — sem forks sob concorrência.
- **Append-only por trigger** (mesma disciplina do `ledger_entries` 0013): `BEFORE UPDATE OR DELETE` lança exceção. O repositório não expõe update/delete.

## 3. Alimentação (§7 M12: "eventos de domínio + decorator @Audited")

- **@Audited (fonte primária, `source='use-case'`)**: `AuditRecorder` (porta em `audit/public-api`, injetada como provider opcional — param `audit?` no fim do construtor; chamadas existentes continuam compilando). Grava DENTRO da transação do caso de uso, com ator, papel, `request_id` e before/after explícitos (whitelist por chamada — sem diff automático). Instrumentados (14):
  - payments: `ConfirmPayment`, `RejectPayment`, `RefundPayment`, `CancelPayment`
  - credits: `ManualAdjust`
  - scheduling: `CorrectStatus` (D-08 — motivo obrigatório, desfecho do crédito no after)
  - patients: `SetPatientStatus` (deactivate/reactivate)
  - catalog: `CreateTemplate`, `UpdateTemplate` (cobre activate/deactivate)
  - availability: `PutRules`, `PutSettings`, `CreateTimeOff`, `CreateBlock`
  - cancellation-policy: `UpdatePolicy`
- **Eventos (rede de segurança, `source='job'`, ator `system`)**: consumidores de `CreditsExpired.v1`, `PurchaseExpired.v1`, `PurchasePendingExpiryWarning.v1` — transições automáticas com efeito financeiro que não têm caso de uso para instrumentar. O restante dos eventos de domínio NÃO vira trilha de auditoria (não são ações administrativas; o `appointment_history` e o ledger já são dado de domínio — §7 M12 "Distinção").
- Cancelamento/remarcação/agendamento **pelo paciente**: não são ações administrativas — ficam fora (cobertos por histórico + eventos + notificações).

## 4. Leitura da trilha

- `GET /v1/audit?limit&before&after&entityId&action` (PROFESSIONAL) — entradas em ordem desc, cursor por `occurred_at,id`.
- `GET /v1/audit/chain` — `verifyChain`: re-hash de todas as linhas em ordem de `id`; devolve `{ok, checked, brokenAt?}`. Detecta edição (trigger já barra), exclusão (gap na cadeia) e reordenação.

## 5. Dashboard e relatórios (F4.2, sem migração)

- `dashboard/application/GetDashboard` sobre porta `DashboardStore`; `PgDashboardStore` com **SELECTs somente-leitura** sobre os schemas `patients`, `purchases`, `credits`, `scheduling`, `payments` (M13 é módulo de suporte/leitura — "consome apenas queries de outros módulos"; read models por eventos só se houver gargalo medido, §7 M13). Read models alimentados por eventos ficam registrados como dívida.
- Indicadores (§7 M13): atendimentos hoje/7 dias · próximos 5 · pacientes ativos · compras aguardando pagamento · pacotes ativos · pacotes expirando em 7 dias · créditos disponíveis na carteira · **sessões vencidas sem fechamento** (SCHEDULED com `ends_at < now`).
- Relatórios: `GET /v1/reports/appointments?from&to[&format=csv]` e `GET /v1/reports/financial?from&to[&format=csv]` — JSON padrão; `format=csv` devolve `text/csv` (BOM + `;` para Excel pt-BR).

## 6. Testes críticos (§11)

- **audit (unit)**: cadeia — apêndices sequenciais ligam `prev_hash`; `verifyChain` acusa linha adulterada e gap; `redactForAudit` mascara e-mail; canonical JSON estável (chaves ordenadas).
- **audit (int)**: confirmar pagamento → entrada com ator `professional`, `request_id`, before/after; `CorrectStatus` → entrada com motivo e desfecho; **UPDATE/DELETE na tabela lançam exceção** (trigger); `GET /v1/audit` paginado + filtro; `/audit/chain` ok e quebrado (linha editada via SQL direto — o teste usa trigger-off? não: o teste insere via SQL com trigger desativada em tx própria e reverte — impossível; então: quebra simulada apagando com `ALTER TABLE ... DISABLE TRIGGER` dentro do teste e reativando — validação da detecção).
- **dashboard (int)**: cenário real (compra confirmada + agendamentos + correção) → cada indicador confere com contagem SQL manual; estado vazio → zeros, sem erro; CSV com BOM e `;`.
- **E2E (F4.3)**: admin operando (confirma pagamento, corrige estado) → Auditoria lista as entradas com ator/motivo; Relatórios exibe números reais ≥ 1; exportação CSV responde `text/csv`.

## 7. Fora deste plano (registrado para não inflar)

- Lembretes (M11 timers) e job de fechamento automático: Fase 6 (§15.1).
- Exportação/anonimização LGPD (M14 `privacy`): Fase 6.
- Rate limit por IP, retenção do outbox: dívidas existentes (§3 PROJECT.md).
- Read models por eventos para o dashboard: só sob gargalo medido (§7 M13).

## 8. Commits previstos (pipeline 100% verde antes de cada)

1. `feat(audit): F4.1 — trilha imutável com cadeia de hash e instrumentação administrativa`
2. `feat(dashboard): F4.2 — indicadores reais, relatórios e exportação CSV`
3. `feat(web): F4.3 — Relatórios e Auditoria reais no /admin + E2E`
