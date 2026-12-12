# Fase 6 — Hardening, LGPD e go-live (fechamento automático, privacy M14 e §15.1)

> Plano-fonte: `upload/PsicoManager_Plano_de_Desenvolvimento.md` §7 (M14), §9.5–9.6 (desfecho de sessões), §13 (segurança/LGPD), §14 (operação/backup), §15 (linha 6 + checklist 15.3), §18 **D-12** (já resolvido na F5).
> Registro central: `docs/PROJECT.md` §1 (linha "6 — Hardening e go-live"). Dívidas a liquidar aqui: request_id no audit (ALS), rate limit por IP (P-06), retenção do outbox/processed_events (P-05), teste de migração incremental.

## 0. Objetivo e critério de saída

Sessões vencidas sem desfecho **não ficam presas para sempre**: job fecha automaticamente após carência configurável, com trilha (histórico + audit) e correção administrativa como válvula. **LGPD (M14)**: consentimento versionado registrado no cadastro; direitos do titular via `DataSubjectRequest` — exportação agrega todos os módulos registrados e anonimização remove identificadores pessoais **preservando** registros financeiros e de atendimento (obrigação legal), com auditoria imutável por natureza. **Hardening §15.1**: request_id na trilha, rate limit por IP, retenção do outbox, migração incremental testada no CI, teste de restauração de backup executado, teste de carga e intrusão básica documentados. Itens que dependem do usuário (hospedagem, SPF/DKIM/DMARC, DPO/RIPD, termos publicados, UAT/piloto) ficam registrados como pendências explícitas — não bloqueiam a fase.

## 1. Ordem de implementação (dependências)

1. **F6.1 job de fechamento automático** (scheduling) — a dívida mais antiga em aberto (desviada da F3 pela F5). Sem dependências novas.
2. **F6.2 privacy M14** (migração 0022) — consents + data_subject_requests + `PersonalDataProvider` por módulo no composition root. Depende de F6.1 só pelo guard de anonimização (sessões vivas).
3. **F6.3 web + E2E** — Privacidade no /admin (exportar/anonimizar) e aceite de termos no /app; consome os endpoints da F6.2.
4. **F6.4 hardening platform** — ALS request_id no audit, rate limit por IP, job de retenção, teste de migração incremental no CI.
5. **F6.5 go-live** — backup/restauração executada, carga, intrusão básica, runbooks + checklist 15.3 + fechamento do registro.

## 2. Modelagem (F6.2, migração 0022)

- `privacy.consents`: `id` uuid PK · `patient_id` uuid NOT NULL · `document` text CHECK (`terms-of-use` | `privacy-policy`) · `version` int NOT NULL · `origin` text CHECK (`SELF_SIGNUP` | `INVITE` | `ADMIN`) · `accepted_at` timestamptz NOT NULL · `created_at`. **UNIQUE (patient_id, document, version)** — re-aceite da mesma versão é o mesmo fato.
- `privacy.data_subject_requests`: `id` uuid PK · `patient_id` uuid NOT NULL · `kind` text CHECK (`EXPORT` | `ANONYMIZE`) · `status` text CHECK (`PENDING` | `COMPLETED` | `FAILED`) default `PENDING` · `requested_by` text (ator) · `requested_at` · `completed_at` · `result` jsonb · `error` text.
- Gravação do consentimento no cadastro: handler do privacy consome `PatientRegistered.v1` (payload ganha `privacyConsent? {termsVersion, privacyPolicyVersion}` opcional — expand de contrato) e registra as duas linhas na tx do dispatcher (idempotência via `processed_events`). Sem acoplamento: privacy não importa patients (nomes LITERAIS, disciplina ADR-0005 §7).

## 3. Job de fechamento automático (F6.1, decisão em ADR-0006)

- **Semântica**: sessão `SCHEDULED` com `ends_at < now − AUTO_CLOSE_GRACE_HOURS` (default 72, config) vira **NO_SHOW** — nunca COMPLETED (só a profissional atesta realização). Desfecho do crédito vem da política `noShowOutcome` (default CONSUME) — igual ao `ResolveAppointment`; carência de 72 h dá à profissional a janela para fechar ela mesma (o dashboard já lista as pendências desde a F4.2).
- **Válvula de correção**: `AdminCorrectStatus` (F3.4) reatribui estado com motivo + lançamentos compensatórios no ledger — o caminho documentado se o auto-close marcar falta e a realidade era outra.
- Actor `system:auto-close` no histórico e `actor {kind:'system'}` no audit (mesma convenção dos jobs de expiração); evento `AppointmentNoShow.v1` publishado ⇒ paciente recebe o e-mail de desfecho (saldo reduzido) do mapa §10, como se a profissional tivesse registrado.
- Idempotência: `updateStatus` com guarda `fromStatus='SCHEDULED'` (otimista) — reexecução só alcança quem ainda é SCHEDULED; lote por execução limitado (100) com tx por sessão (falha em uma não derruba o lote).
- Sem migração nova (consulta reutiliza o índice do EXCLUDE/`ends_at`); job `scheduling.auto-close-overdue` registrado no `JobRegistry` (intervalo 15 min).

## 4. Privacy M14 (F6.2) — providers, endpoints e invariantes

- **Porta `PersonalDataProvider`** (`key`, `export(patientId)`, `anonymize(patientId)`) no privacy; implementações injetadas no composition root (same discipline do audit F4.1):
  - `identity` — export: e-mail/nome/verificação; anonymize: `email → anon.<userId>@serena.invalid`, `name → 'Titular anonimizado'`, tokens de reset/verificação apagados; sessões mantidas (só user_id — pseudônimo, trilha de segurança).
  - `patients` — export: perfil (CPF mascarado); anonymize: `full_name → 'Titular anonimizado'`, `phone/cpf_enc/cpf_blind/birth_date → NULL`.
  - `notifications` — export: fila/histórico (destinatário é dado do próprio titular); anonymize: **DELETE** das linhas do titular (registro operacional, nem financeiro nem de atendimento). Roda ANTES de identity (precisa do e-mail original para casar `recipient`).
  - `scheduling` — export: agendamentos + histórico; anonymize: **preservado** (registro de atendimento; só FKs pseudônimas — patient_id).
  - `financial` (purchases + credits + payments) — export: compras/lotes/ledger/pagamentos; anonymize: **preservado** (integridade do ledger é invariante núcleo do sistema; obrigação legal).
  - `audit` — export: entradas relacionadas (e-mails já mascarados na escrita — F4.1 `redactForAudit`); anonymize: **no-op imutável** (trigger bloqueia UPDATE; base legal de responsabilização). Registrado como invariant.
- **Ordem de execução do anonymize**: notifications → patients → identity; preserved (scheduling/financial/audit) em qualquer ordem. A ordem é responsabilidade do composition root, documentada no módulo.
- **Endpoints (ADMIN)**: `POST /v1/privacy/requests {patientId, kind}` executa sincronamente e devolve o resultado completo (result também persistido em jsonb); `GET /v1/privacy/requests` lista; `GET /v1/privacy/requests/:id` devolve o resultado integral; `POST /v1/privacy/consents` (registro manual — papel, origin ADMIN) e `GET /v1/privacy/consents?patientId=`; `GET /v1/privacy/documents` (público — versões correntes de termos/privacidade para o checkbox do /app).
- **Guard de anonimização**: 409 `ANONYMIZE_CONFLICT` se o titular tem sessão viva (`SCHEDULED`/`AWAITING_RESCHEDULE`) — o DPO re-pede após o fechamento; evita agenda da profissional apontando para um cadastro que virou 'Titular anonimizado' no meio de tratamentos.

## 5. Hardening platform (F6.4)

- **request_id no audit (dívida)**: middleware HTTP grava `requestId` num ALS da requisição; o recorder do audit lê de uma porta `RequestContext` (implementação ALS injetada pelo root). Coluna já existe — passa a ser preenchida; int-test valida ponta a ponta.
- **Rate limit por IP (P-06)**: limiter em memória no platform (janela deslizante por `ip+rota`), aplicado a `/v1/auth/*` (register, login, forgot, reset) — complementa o bloqueio por conta (ataque distribuído em muitas contas). 429 problem+json + `Retry-After`. Config `RATE_LIMIT_IP_MAX` (default 50) / `RATE_LIMIT_IP_WINDOW_SEC` (default 60).
- **Retenção (P-05)**: job `platform.retain-events` — apaga `outbox` `PUBLISHED` há mais de `OUTBOX_RETENTION_DAYS` (default 7), `processed_events` há mais de `PROCESSED_EVENTS_RETENTION_DAYS` (default 30) e `notifications` `SENT` há mais de `NOTIFICATIONS_RETENTION_DAYS` (default 90). PENDING/DEAD nunca tocados; payload do outbox deixa de vazar tokens para sempre (P-05 mitigado de vez).
- **Migração incremental (dívida)**: `migrate()` ganha opção `to` (interna); teste de integração cria banco temporário, migra até a penúltima, completa, e confere checksums iguais ao "do zero" + re-execução no-op. Entra no CI pelo projeto `integration` (sem passo novo).

## 6. Go-live (F6.5) — verificado no sandbox; usuário decide o resto

- **Backup/restauração (§14, 15.3)**: `scripts/backup-restore-test.sh` no repo — pg_dump lógico do banco dev → restore em banco isolado → migrator sem pendências + contagens de linhas batem + tempo medido (RTO; RPO=0 no dump lógico, documentado). Executado de verdade; números no runbook.
- **Teste de carga (§14)**: `scripts/load-test.mjs` (sem dependências) — VUs em login/catálogo/grade/agendamento contra a :3000; p50/p95/p99 + taxa de erro; alvo declarado p95 < 500 ms no agendamento sob 25 VUs (ressalva de hardware do sandbox documentada).
- **Intrusão básica (§13.1)**: matriz de autorização (papéis × endpoints) e IDOR já cobertos pelos testes existentes; soma: payloads de SQLi rejeitados pela borda Zod, flags de cookie, headers de segurança, rate limit IP, cadeia de audit. Achados e status no `docs/runbooks/go-live.md`.
- **Checklist 15.3**: `docs/runbooks/go-live.md` com cada item marcado — feito no sandbox ou **pendente de ação do usuário** (hospedagem/região Brasil, SPF/DKIM/DMARC, termos e política publicados, DPO/RIPD, UAT com a psicóloga, piloto controlado, plano de rollback em produção). P-03 (staging) é decisão de hospedagem — pendência do usuário, não da fase.

## 7. Testes críticos (§11)

- **F6.1 unit**: corte da carência (exatamente no limite não fecha); política RETURN ⇒ release com carência; lote respeita limite.
- **F6.1 int (PG real)**: vencida há 80 h → job ⇒ NO_SHOW + histórico (actor system) + crédito CONSUME + e-mail de desfecho na fila + entrada de audit com request_id da F6.4 (quando disponível); vencida há 10 h ⇒ intocada; reexecução ⇒ no-op; concorrência job × `ResolveAppointment` ⇒ exatamente 1 desfecho (guarda otimista).
- **F6.2 int**: cadastro com aceite ⇒ 2 linhas de consent (handler idempotente); EXPORT ⇒ resultado cobre TODOS os providers registrados (tabela-driven, prova o "pronto quando" do M14); ANONYMIZE com sessão viva ⇒ 409; sem sessão viva ⇒ e-mail/nome/CPF/token trocados, financeiro/audit INTACTOS, login antigo quebra; lista/detalhe de requests.
- **F6.3 E2E**: admin exporta JSON de um paciente; tentativa de anonimizar titular com sessão viva mostra o conflito; /app onboarding exige o aceite e o envia.
- **F6.4 int**: burst do mesmo IP acima do limite ⇒ 429 com Retry-After, outro IP segue normal; job de retenção apaga só o vencido (PENDING/DEAD/recentes ficam); migração incremental checksums iguais; audit com request_id preenchido.
- **F6.5**: execução real dos scripts (números no runbook), não só teste de unidade deles.

## 8. Fora deste plano (registrado para não inflar)

- Canal WhatsApp e preferências por canal (V2, §15.4); Pix/cartão (V2); read models por eventos (só sob gargalo medido); code-splitting das SPAs (warning); RLS como 2ª camada (dívida antiga, defesa em profundidade).
- **Pendente do usuário, não da fase**: push GitHub, hospedagem/staging (P-03), SPF/DKIM/DMARC, publicação dos termos, DPO/RIPD, UAT/piloto, rollback de produção.

## 9. Commits previstos (pipeline 100% verde antes de cada)

1. `docs: plano da Fase 6 — hardening e go-live (fechamento automático, privacy M14, §15.1)`
2. `feat(scheduling): F6.1 — fechamento automático de sessões vencidas (job + ADR-0006)`
3. `feat(privacy): F6.2 — M14 consentimentos + exportação/anonimização LGPD (migração 0022)`
4. `feat(web): F6.3 — Privacidade no /admin e aceite de termos no /app + E2E`
5. `feat(platform): F6.4 — request_id via ALS, rate limit por IP, retenção e migração incremental`
6. `docs: sessão 14 — F6.1–F6.5 entrega, go-live verificado e FECHA a Fase 6 no registro central`
