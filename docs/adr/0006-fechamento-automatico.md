# ADR 0006 — Fechamento automático de sessões vencidas (F6.1)

- **Status:** aceito
- **Data:** 2026-12-12
- **Módulos afetados:** scheduling, credits (via casos de uso existentes), notifications/audit (efeito)

## Contexto

Sessão `SCHEDULED` cujo término passou fica com o crédito **reservado para sempre** (§5.3: lote vencido não mexe em reservados) e o horário conta como pendência no dashboard (M13). A especificação adia o "job de fechamento automático" para a Fase 6 desde a Fase 3. Sem ele, a carteira do paciente trava e o ledger nunca fecha essas sessões.

## Decisão

1. **Semântica**: após carência `AUTO_CLOSE_GRACE_HOURS` (default 72 h) do término, a sessão vira **NO_SHOW** — nunca COMPLETED, porque só a profissional atesta a realização (§9.5). A carência dá à profissional a janela de fechar ela mesma; o dashboard lista as pendências desde o término (F4.2).
2. **Desfecho do crédito**: a MESMA decisão do `ResolveAppointment` — política `noShowOutcome` (default CONSUME). Se a política devolve (RETURN), o release usa a carência de lote vencido existente (graceDays).
3. **Válvula de correção**: `AdminCorrectStatus` (D-08) reatribui estado com motivo obrigatório e lançamentos compensatórios no ledger — é o caminho documentado quando o auto-close marcar falta e a realidade era outra. A máquina de estados propositalmente NÃO permite transição direta a partir de NO_SHOW; correção é ato administrativo auditado.
4. **Concorrência/idempotência**: `updateStatus` condicional (`fromStatus='SCHEDULED'`) — se a profissional fechar primeiro, o job vê 0 linhas e pula (não lança erro); reexecução do job é no-op natural. Uma transação POR sessão (limite 100/execução).
5. **Trilha**: histórico com actor `system:auto-close` + evento `AppointmentNoShow.v1` (o paciente recebe o mesmo e-mail de desfecho do mapa §10) + entrada de audit `scheduling.appointment.auto-closed` com `actor {kind:'system'}`, `source:'job'`.

## Alternativas consideradas

- **Auto-close como COMPLETED após carência** — rejeitado: fabrica atendimento que só a profissional pode atestar; risco financeiro e ético.
- **Auto-close devolvendo o crédito (RETURN fixo)** — rejeitado: divergiria da política de falta que a profissional configurou (a mesma regra vale para falta declarada manualmente); correção administrativa cobre o caso excepcional com trilha.
- **Apenas notificar a profissional, nunca fechar** — rejeitado: não resolve o crédito preso; a notificação de desfecho ao paciente continua existindo pelo evento.

## Consequências

- A carência default (72 h) é configurável por env; o job varre a cada 15 min (`scheduling.auto-close-overdue` no `JobRegistry`).
- Sessões muito antigas (backlog) fecham em lotes de 100 por execução.
- O e-mail de desfecho ao paciente passa a poder ser disparado sem ação humana — o conteúdo é neutro (§12) e o motivo no histórico diz "Fechamento automático".
