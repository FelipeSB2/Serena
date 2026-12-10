# @serena/web-patient — M15 (área do paciente)

SPA mobile-first (base `/app/`) do produto **ConexãoBem** — design derivado da imagem de
referência enviada pelo usuário ("Interface ConexãoBem para Saúde Mental", 2026-12-10).

- **Fluxos reais** (F1.1–F1.6): login (com 2FA e troca de senha inicial forçada), cadastro,
  verificação de e-mail, recuperação de senha, onboarding de paciente (`POST /v1/patients`),
  catálogo de pacotes, perfil (troca de senha, 2FA com QR + códigos de recuperação).
- **Telas de demonstração** (Fases 2–6, sinalizadas com badge): saldo, agendamento
  (calendário + horários), histórico, confirmação.
- Regra de ouro: nenhuma política decidida no cliente — erros do servidor sempre visíveis.

Desenvolvimento: `pnpm --filter @serena/web-patient dev` (proxy `/v1` → localhost:3000).
Build: `vite build` → servido pela API em `/app` no sandbox (plano D-W-3).
