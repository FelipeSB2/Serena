# @serena/web-admin — M16 (painel da psicóloga)

SPA desktop (base `/admin/`) do produto **ConexãoBem** — sidebar escura com agenda como área
central, conforme a imagem de referência do usuário.

- **Fluxos reais** (F1.1–F1.6): login (2FA + troca de senha inicial forçada do seed F1.4),
  pacientes (lista/busca/cadastro/detalhe/ativação — `POST /v1/patients` etc.), pacotes
  (catálogo completo F1.6), perfil profissional (`GET/PATCH /v1/professionals/me`), 2FA.
- **Telas de demonstração** (badge): agenda (timeline Dia/Semana/Mês), relatórios (KPIs + gráfico
  SVG), notificações, progresso de pacotes do paciente, pagamentos (empty-state honesto).
- Regra de ouro: nenhuma política decidida no cliente.

Desenvolvimento: `pnpm --filter @serena/web-admin dev` (proxy `/v1` → localhost:3000).
Build: `vite build` → servido pela API em `/admin` no sandbox (plano D-W-3).
