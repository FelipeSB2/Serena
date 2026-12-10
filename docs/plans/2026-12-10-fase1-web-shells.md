# Plano — F1.7 web shells (`packages/contracts`, `packages/ui`, `web-patient`, `web-admin`) + testes de UI

> **Contexto:** instrução explícita do usuário (2026-12-10): a interface gráfica ainda não existia
> ("só aparece a landing page"); ele enviou a imagem de referência
> `upload/Interface ConexãoBem para Saúde Mental (1).png` com telas do ponto de vista do cliente e
> dos funcionários, pediu para usá-la como referência e perguntou "cadê os testes de UI?".
> Isso antecipa a metade "shells web" da F1.7 (kanban do PROJECT.md §3) — instrução de usuário
> mais recente tem prioridade sobre a ordem do kanban (regra do ciclo cron, passo 2).

## 1. Objetivo e escopo

Entregar as duas SPAs do plano (M15 `web-patient`, M16 `web-admin`) com o design system derivado
da imagem de referência, **fluxos reais** onde o backend existe (F1.1–F1.6) e **dados de
demonstração claramente sinalizados** onde o módulo ainda não existe (Fases 2–6), mais uma suíte
de testes de UI ponta a ponta (Playwright) rodando no pipeline.

### Fora de escopo (próximas fases)

Agendamento real (Fase 3), pagamentos/credits (Fase 2–4), relatórios reais (Fase 5),
notificações in-app (Fase 6), compra de pacote pelo paciente (Fase 2).
Essas telas entram como _shells_ com fixtures — exatamente como o plano prevê:
"telas do `web-admin` e `web-patient` acompanham cada fase com contratos mockados via
`packages/contracts`" (§15, Fase 1).

## 2. Decisões (D-*)

- **D-W-1 — Marca do produto × nome do sistema.** A imagem referencia o produto
  **ConexãoBem** (lótus, "Cuidar de você também é importante"). O sistema/repo permanece
  **Serena** (renomeio já homologado, sessão 3). As SPAs usam a marca ConexãoBem no UI;
  o índice da API (`GET /`) segue "Serena API".
- **D-W-2 — Stack conforme plano §5:** React + Vite + TypeScript,
  TanStack Router (programático, sem codegen) + TanStack Query, Tailwind CSS v4
  (CSS-first `@theme`), primitivos Radix apenas onde a acessibilidade é cara
  (`react-dialog`, `react-tabs`), ícones `lucide-react`. Sem biblioteca de gráficos —
  o gráfico de linha dos relatórios é SVG próprio (30 linhas, segue o desenho da referência).
- **D-W-3 — Servimento no sandbox (restrição de entrega):** o painel de preview expõe
  **somente a porta 3000**, onde roda a API. Portanto a API serve os `dist` das duas SPAs:
  `/app` (paciente) e `/admin` (psicóloga), com _fallback_ de SPA (history API) para rotas
  internas. No `docker-compose.yml` canônico (fora do sandbox) as SPAs continuam apps
  independentes — o servimento estático é um adaptador de entrega, não arquitetura.
- **D-W-4 — `packages/contracts` como fonte única de tipos do front:** schemas Zod
  espelhando os contratos HTTP reais (auth/identity, professionals, patients, catalog) +
  **fixtures** dos módulos ainda não construídos (agenda, notificações, relatórios, saldo).
  Os fixtures moram em `contracts/fixtures` e são o único lugar com dado fake — a UI nunca
  inventa dado de negócio.
- **D-W-5 — Testes de UI = Playwright E2E** (`apps/e2e`) contra a API real + banco real:
  a suíte sobe a própria API na porta 3100 com o banco `serena_test` (reset + migrações +
  seed determinístico), exercita os fluxos reais pelos browsers headless e derruba tudo.
  Chromium do cache do sandbox (ms-playwright 1.57, sem download). Entra no
  `quality-pipeline.sh` como etapa `test:ui`.
- **D-W-6 — Regra de ouro (M15):** o cliente não decide política — a UI reproduz
  `previewOutcome`/erros do servidor; zero regra de negócio duplicada no front.
- **D-W-7 — Acessibilidade:** WCAG 2.1 AA como alvo declarado (contraste da paleta
  verificado, foco visível, labels em todos os campos, navegação por teclado nos
  componentes Radix).

## 3. Telas (da imagem de referência × implementação)

### web-patient (`/app`, mobile-first, bottom nav Início/Agenda/Histórico/Perfil)

| Referência (imagem)         | Implementação                                                                                                   | Dados                                                 |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Login (lótus, e-mail/senha) | `/entrar` — login real + etapa 2FA (challenge) + troca de senha inicial forçada                                 | Real (F1.1/3/4)                                       |
| —                           | `/criar-conta`, `/verificar-email` (token via query), `/esqueci-senha`, `/redefinir-senha`                      | Real (F1.1/2)                                         |
| Home "Olá, Maria!"          | `/` — card "Seu saldo", "Agendar atendimento", próximos atendimentos, atalhos (Meus pacotes/Histórico/Cancelar) | Saldo/próximos: fixture; nome: `/me` real             |
| "Escolha um dia"            | `/agendar` — calendário mensal + chips de horário + confirmação                                                 | Fixture (badge "Demonstração" — agendamento é Fase 3) |
| "Agendamento realizado!"    | `/agendamento-confirmado` — check, resumo, "Ver meus atendimentos"                                              | Fixture                                               |
| "Meu histórico"             | `/historico` — tabs Atendimentos/Pacotes                                                                        | Fixture (badge)                                       |
| "Meus pacotes"              | `/pacotes` — pacotes ativos do catálogo (nome real quando existir) + mock de compra                             | Catálogo: real (F1.6); saldo: fixture                 |
| "Perfil"                    | `/perfil` — dados reais, verificação de e-mail, troca de senha, 2FA (enroll com QR + recovery codes)            | Real (F1.1/2/3)                                       |
| —                           | `/completar-cadastro` — onboarding do paciente (`POST /v1/patients`) quando `/patients/me` 404                  | Real (F1.5)                                           |

### web-admin (`/admin`, desktop, sidebar Agenda/Pacientes/Pacotes/Pagamentos/Relatórios/Configurações)

| Referência (imagem)    | Implementação                                                                                            | Dados                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | --------------------- |
| —                      | `/entrar` — login + 2FA + **troca de senha inicial obrigatória** (fluxo do seed F1.4)                    | Real                  |
| "Minha Agenda"         | `/agenda` — Dia/Semana/Mês, timeline com blocos de consulta                                              | Fixture (Fase 3)      |
| "Detalhes do Paciente" | `/pacientes/:id` — perfil real + contatos + pacotes (progresso fixture) + "Registrar Atendimento" (demo) | Real (F1.5) + fixture |
| —                      | `/pacientes` — busca/lista real + cadastro real (dialog `POST /v1/patients`)                             | Real (F1.5)           |
| —                      | `/pacotes` — lista real + criar/ativar/desativar (`/v1/packages`)                                        | Real (F1.6)           |
| "Relatórios"           | `/relatorios` — 3 KPIs + gráfico de linha SVG ("Evolução dos Atendimentos")                              | Fixture (Fase 5)      |
| "Notificações"         | `/notificacoes` — feed com ícones coloridos e "Marcar todas como lidas"                                  | Fixture (Fase 6)      |
| "Pagamentos"           | `/pagamentos` — shell com empty-state declarando a fase                                                  | —                     |
| "Configurações"        | `/configuracoes` — perfil profissional real (`GET/PATCH /professionals/me`) + 2FA                        | Real (F1.3/4)         |

Landing `GET /`: ganha dois cartões de acesso (Portal do Paciente / Painel da Psicóloga);
a interface de envio para o GitHub (sessão 2) permanece intacta.

## 4. Estrutura criada

```
packages/contracts/   # schemas Zod + tipos + fixtures (D-W-4)
packages/ui/          # tokens Tailwind v4 + componentes compartilhados (Button, Card, …)
apps/web-patient/     # SPA M15 (base /app/)
apps/web-admin/       # SPA M16 (base /admin/)
apps/e2e/             # Playwright: landing + patient + admin (fluxos reais)
```

A API ganha `platform/http/spa.middleware.ts` (express.static + fallback) registrado no
`configure-app` — não conhece módulos de domínio, é adaptador de entrega (D-W-3).

## 5. Testes de UI (apps/e2e)

- `landing.spec.ts` — índice renderiza, links para `/app` e `/admin`.
- `patient.spec.ts` — criar conta (validação + sucesso + aviso de e-mail); login com senha
  errada (erro do servidor em problem+json); login real → home com saudação nominal;
  onboarding de paciente; navegação (agendar/histórico/pacotes/perfil); logout.
- `admin.spec.ts` — login com senha errada; login da profissional de seed → **troca de senha
  inicial forçada** → agenda com sidebar; pacientes (lista + criação real + detalhe);
  pacotes (lista + criação real); relatórios/notificações com fixtures; logout; deep-link
  `/admin/agenda` (SPA fallback).
- Infra: `global-setup` reseta `serena_test`, roda migrações e seed determinístico
  (`SEED_PROFESSIONAL_PASSWORD` fixo); `webServer` sobe a API em `:3100` reusando os `dist`.

## 6. Critérios de pronto

1. `quality-pipeline.sh` 100% verde incluindo as novas etapas (`build:web`, `test:ui`).
2. Preview na porta 3000 com as duas áreas navegáveis e a landing linkando ambas.
3. Nenhuma regra de negócio duplicada no front (D-W-6); erros do servidor sempre visíveis.
4. Fixtures sinalizados como demonstração onde o módulo não existe.
5. Conventional commit + atualização do PROJECT.md (kanban §3, changelog §5).
