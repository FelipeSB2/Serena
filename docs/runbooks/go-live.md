# Runbook de go-live — Fase 6 (§15.3)

> F6.5 — verificação de go-live executada no sandbox em **2026-12-12**. Este
> runbook registra: o que foi **executado e comprovado** aqui (com números), o
> que é **pendência de ação do usuário** (hospedagem, DNS de e-mail, termos,
> DPO, UAT, piloto) e os procedimentos operacionais (backup/restauração,
> rollback, operação diária).
>
> Fonte: plano §13 (segurança/LGPD), §14 (operação/backup), §15.3 (checklist).
> Registro central: `docs/PROJECT.md` §1 (linha "6 — Hardening e go-live").

## 1. Checklist 15.3 — estado item a item

| Item                                                                                     | Status                                            | Evidência                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Todos os testes de concorrência e propriedades verdes no CI                              | **Verificado no sandbox**                         | Pipeline completo verde: format, lint, typecheck, unit, arch, integração (PG real), build, E2E 19/19, OpenAPI drift-check. Concorrência núcleo: `50 reservas concorrentes no mesmo horário = 1 sucesso` (scheduling.int), `N grants concorrentes → exatamente 1 lote` e ledger append-only (credits.int §F2.2), dupla confirmação de pagamento = 1 concessão (payments/purchases.int). CI no host do usuário: pendência de push (ver §5). |
| Reconciliação do ledger sem divergências por 14 dias em _staging_                        | **Parcial — pendente do usuário**                 | As propriedades que a reconciliação verificaria estão testadas a cada execução (`credits.int.test.ts`: conservação, contadores ≥ 0, append-only). O soak de 14 dias exige _staging_ (P-03 — decisão de hospedagem). Com hospedagem definida: ligar `JOBS_ENABLED` e monitorar `platform.processed_events`/divergências por 14 dias.                                                                                                       |
| Backup restaurado com sucesso em ambiente isolado; RPO/RTO medidos                       | **Verificado no sandbox**                         | `scripts/backup-restore-test.sh` executado 2× (ver §2): 30/30 tabelas e 55/55 e 217/217 linhas idênticas; migrator no banco restaurado sem pendências ("Nada a migrar"); **RTO ≈ 0,7 s** (banco vazio → restaurado e verificado, hardware do sandbox); **RPO do dump = 0** (snapshot consistente); em produção RPO = intervalo entre backups (agendar diário, §14: meta RPO ≤ 15 min com PITR quando houver hospedagem).                  |
| SPF, DKIM e DMARC configurados; entregabilidade validada                                 | **Pendente do usuário**                           | Depende do domínio de e-mail de produção. No sandbox `EMAIL_DRIVER=console` valida o CONTEÚDO dos templates (§10) sem envio real. Na hospedagem: configurar registros DNS + provedor SMTP (`EMAIL_DRIVER=smtp`) e validar entrega antes do piloto.                                                                                                                                                                                        |
| Termos de uso e política de privacidade publicados; consentimento registrado no cadastro | **Código pronto; publicação pendente do usuário** | Consentimento versionado gravado no cadastro e no autocadastro (F6.2, `privacy.consents`, migração 0022), com aceite obrigatório no onboarding do /app (E2E `privacy-lgpd.spec.ts`). Publicar os textos legais e fixar `TERMS_VERSION`/`PRIVACY_POLICY_VERSION` definitivos no `.env` de produção.                                                                                                                                        |
| Encarregado (DPO) definido; RIPD elaborado; plano de incidentes                          | **Pendente do usuário**                           | O sistema fornece as ferramentas: exportação integral do titular e anonimização com preservação legal (M14), trilha de audit imutável com cadeia de hash (F4.1), request_id por requisição (F6.4). Documento jurídico (RIPD) e designação do DPO são do consultório.                                                                                                                                                                      |
| Teste de carga e intrusão básicos concluídos; achados críticos corrigidos                | **Verificado no sandbox**                         | Carga: §3 (alvo p95 < 500 ms no agendamento @ 25 VUs **atingido** — p95 = 311 ms, 0 erros). Intrusão: §4 (SQLi inerte por construção, login sem contorno, cookies HttpOnly/SameSite=None/Secure, rate limit por IP 429 + Retry-After, matriz de autorização e IDOR verdes nos testes de módulo, cadeia de audit íntegra). **Nenhum achado crítico.**                                                                                      |
| Alertas e runbooks ativos; contato de plantão definido                                   | **Parcial — pendente do usuário**                 | Runbooks: este documento + `github-privado.md`. Health checks: `/healthz`. Jobs operacionais (retenção, auto-close, lembretes) com `JOBS_ENABLED`. Alertas/monitoração externa (§14: Sentry, OTel, alertas de outbox) exigem a hospedagem — instalar no provisionamento.                                                                                                                                                                  |
| UAT aprovado pela psicóloga; piloto concluído                                            | **Pendente do usuário**                           | Fluxo completo navegável no preview (paciente e painel). Executar UAT estruturado com a psicóloga e piloto com 2–3 pacientes reais por 2 semanas antes de abrir.                                                                                                                                                                                                                                                                          |
| Plano de rollback testado                                                                | **Verificado no sandbox**                         | §6: rollback de aplicação (tag anterior + `migrate` idempotente) e rollback de dados (restauração do backup — o mesmo caminho do §2, executado de verdade).                                                                                                                                                                                                                                                                               |

## 2. Backup e restauração (executado de verdade)

**Procedimento** (`scripts/backup-restore-test.sh`; saída completa registrada
no log do sandbox fora do repo — os números medidos estão nas tabelas abaixo):

1. Dump lógico consistente do banco de origem (uma transação `REPEATABLE READ`;
   data-only, 1 statement por linha, FK em ordem topológica) —
   `scripts/backup-restore.mjs`.
2. Banco isolado recriado (`serena_restore_test`).
3. Schema pelo **migrator** (o caminho testado no CI; nunca DDL artesanal).
4. Carga do dump (todas as linhas, `platform.schema_migrations` reposta,
   sequences religadas com `setval`).
5. Verificação: contagens de linha por tabela origem × restaurado **idênticas**
   e `migrate` re-executado no restaurado → "Nada a migrar".

**Números medidos (sandbox, PG embutido, hardware compartilhado):**

| Métrica                      | Banco demo (55 linhas)   | Banco pós-E2E (217 linhas) |
| ---------------------------- | ------------------------ | -------------------------- |
| Tabelas cobertas             | 30/30                    | 30/30                      |
| Linhas idênticas             | 55/55                    | 217/217                    |
| Janela de backup (dump)      | 148 ms (16 KB)           | 140 ms (68 KB)             |
| **RTO** (vazio → verificado) | **720 ms**               | **679 ms**                 |
| RPO do dump                  | 0 (snapshot consistente) | 0                          |

**Operação em produção:** agendar o dump diário (cron/pg_dump equivalente),
reter conforme política (§14 sugere completo diário + PITR quando a
hospedagem oferecer), e **re-executar este teste a cada troca de versão maior
e ao menos trimestralmente** (§14).

> **Incidente real que motivou disciplina (2026-12-12):** um recycle do
> sandbox corrompeu arquivos de relações do banco dev (`availability.blocks`
> ilegível, 4 tabelas truncadas para reparo, 1 índice com opclass perdida no
> catálogo). A recuperação foi recriar o banco + migrator + seed — exatamente
> o caminho do teste acima — e o estado voltou íntegro. Sem backup prévio, o
> custo teria sido a perda dos dados de demonstração; com o agendamento
> diário em produção, o mesmo cenário se resolve com dump + RTO medido.

## 3. Teste de carga (executado de verdade)

`scripts/load-test.mjs` contra a API real (`:3000`, 25 VUs, Node sem
dependências; setup 100% pela API pública; saída completa no log do sandbox
fora do repo).

| Fase                             | Ops |    p50 |        p95 |    p99 | Erros |
| -------------------------------- | --: | -----: | ---------: | -----: | ----: |
| login                            |  25 | 141 ms |     227 ms | 229 ms |     0 |
| catálogo (`/v1/packages`)        | 250 |  19 ms |      50 ms |  53 ms |     0 |
| grade (`/v1/availability/slots`) | 250 |  94 ms |     126 ms | 148 ms |     0 |
| grade relida no agendamento      | 151 |  44 ms |      83 ms | 100 ms |     0 |
| **agendamento (POST)**           |  86 | 133 ms | **311 ms** | 591 ms | **0** |

- **Alvo declarado (§14): p95 < 500 ms no agendamento sob 25 VUs → ATINGIDO
  (311 ms).**
- Contenção observada e CORRETA: 31 conflitos 409 (o `EXCLUDE` garante
  exatamente 1 vencedor por horário — §9.2) e 14 operações sem horário
  (agenda do dia cheia), nenhuma contada como erro.
- O rate limit por IP (F6.4) limitou logins acima de 50/60 s com 429 +
  `Retry-After` — proteção funcionando; o script recupera esperando a janela.
- **Ressalva:** hardware compartilhado do sandbox — os números são evidência
  de execução e ordem de grandeza, não teto do sistema. Repetir na
  hospedagem real antes do piloto (mesmo comando, `--target` apontando para o
  ambiente).
- Efeito colateral documentado: o teste polui o alvo com um paciente e ~86
  agendamentos — executar somente contra ambiente descartável.

## 4. Intrusão básica (§13.1) — postura e evidências

| Vetor                                   | Postura                                                                                                                                       | Evidência                                                                                                                                                |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Injeção SQL                             | Payloads são **dado inerte por construção**: toda entrada passa pela borda Zod e toda persistência é parametrizada (`$n`); nunca concatenação | `intrusion-basic.int.test.ts`: cadastro com `Robert'); DROP TABLE patients; --` → 201, tabela intacta, nome volta literal; login com `' OR '1'='1` → 401 |
| Autenticação / força bruta              | Bloqueio por conta (F1.x) **+ rate limit por IP** nas rotas `/v1/auth/*` (50/60 s, 429 problem+json + `Retry-After`)                          | `hardening.int.test.ts` (F6.4); demonstrado de novo na carga (§3)                                                                                        |
| Autorização (papéis × endpoints) e IDOR | Matriz de autorização e vazamento de tenant testados por módulo; tenant decidido pelo ATOR, nunca pelo corpo                                  | `patients.int`, `catalog.int`, `payments.int`, `professionals.int`, `scheduling.int`, `privacy.int`                                                      |
| Sessão / cookies                        | `HttpOnly` + `SameSite=None; Secure` sempre; refresh restrito a `/v1/auth`; rotação de refresh                                                | `identity/interface/cookies.ts` (ADR-0005 §2), `intrusion-basic.int.test.ts`, regressão E2E `embed.spec.ts`                                              |
| Trilha de auditoria                     | Imutável (UPDATE/DELETE bloqueados), cadeia de hash que detecta adulteração, `request_id` em cada entrada                                     | `audit.int.test.ts` (F4.1), `hardening.int.test.ts` (F6.4 ALS)                                                                                           |
| LGPD                                    | Exportação integral do titular; anonimização preserva financeiro/atendimento (obrigação legal); guard de sessão viva                          | `privacy.int.test.ts`, E2E `privacy-lgpd.spec.ts`                                                                                                        |
| Segurança de transporte                 | `Secure` nos cookies exige HTTPS em produção (terminar TLS na hospedagem/proxy)                                                               | Pendência de provisionamento (§5)                                                                                                                        |

**Achados críticos: nenhum.** Achado operacional: logins em rajada de um
mesmo IP recebem 429 corretamente (comportamento desejado; documentado no
teste de carga).

## 5. Pendências que dependem do usuário (não bloqueiam a fase)

1. **Hospedagem com região Brasil** (P-03) — provisionar PG gerenciado ou VM +
   Docker Compose; variáveis de produção no `.env` (chaves `FIELD_ENC_KEY` e
   `TOTP_ENC_KEY` geradas no segredo do host, nunca commitadas;
   `SANDBOX_TOOLS_ENABLED=false`).
2. **Push do repo para o GitHub privado do projeto** (runbook
   `github-privado.md`) — o CI (pipeline igual ao §1) passa a rodar lá.
3. **SPF/DKIM/DMARC + SMTP real** e validação de entregabilidade.
4. **Publicação dos termos/política** e fixação das versões definitivas.
5. **DPO/RIPD + plano de incidentes** (documentos do consultório).
6. **Monitoração/alertas** (Sentry + health checks externos no `/healthz`).
7. **UAT com a psicóloga + piloto controlado** (2–3 pacientes, 2 semanas).
8. **Repetir carga e backup-teste na hospedagem real** (comandos §2/§3).

## 6. Rollback (testado no sandbox)

**Aplicação (rollback de código):**

1. `git checkout <tag-anterior>` (cada fase tem commit conventional; o bundle
   `serena.bundle` carrega o histórico completo).
2. `pnpm install && pnpm --filter @serena/api migrate` — o migrator é
   idempotente e as migrações são aditivas (toda a Fase 6: `0022_privacy_init`
   cria, nada destrói), então a tag anterior roda contra o schema atual.
3. Reiniciar a API; `/healthz`.

**Dados (rollback de conteúdo):** restaurar o último dump diário pelo
procedimento §2 (banco isolado → migrator → load → contagens batem → trocar a
URL do banco no `.env`). O RTO medido no sandbox (sub-segundo) não extrapola
direto para produção — medir na hospedagem.

**Contenção (sessão ao vivo):** se um rollback de dados for necessário com a
agenda em uso, o guard de anonimização (409 `ANONYMIZE_CONFLICT`) mostra o
padrão: nunca destruir estado com sessões vivas sem tratar os desfechos.

## 7. Operação diária (resumo)

- **Jobs** (`JOBS_ENABLED=true`): outbox/notificações (poll 1 s), lembretes
  D-24 h, expiração de compras pendentes (7 d), aviso de pacote perto de
  vencer, auto-close de sessões vencidas (carência 72 h, `ADR-0006`),
  retenção do outbox (7 d)/processed_events (30 d)/notificações SENT (90 d).
- **Verificações regulares:** `/healthz`; fila `notifications` sem `DEAD`
  crescente; `platform.schema_migrations` íntegra; backup diário presente.
- **Correção administrativa:** `POST /v1/appointments/:id/correct` com motivo
  (válvula documentada do auto-close, F3.4).
