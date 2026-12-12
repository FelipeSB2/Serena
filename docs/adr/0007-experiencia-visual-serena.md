# ADR-0007 — Experiência visual Serena: camada client-side, jardim determinístico e privacidade por padrão

**Data:** 2026-12-12 · **Estado:** aceito · **Contexto:** Fase 7 (experiência Serena) · **Plano-fonte:** `download/Serena_Plano_de_Experiencia_Visual.md`

## Contexto

A Fase 6 entregou a plataforma funcional completa (F1–F6). O plano de experiência visual do usuário pede uma interface **biofílica, fluida e interativa** para o `/app` — paleta própria (azul profundo, sálvia, lavanda, pêssego, off-white), gradientes dinâmicos, interações líquidas, **gamificação não competitiva** (jardim generativo) e preferências de estímulo — preservando funcionalidade e arquitetura (§8) e mantendo o `/admin` produtivo (§6).

## Decisão

1. **A experiência é 100% client-side.** Nenhuma rota, migração ou tabela nova; nenhum dado de experiência trafega pela API. A camada vive em `apps/web-patient/src/experience/` e em tokens do `packages/ui`. Isso garante o requisito "preservar a funcionalidade e a arquitetura existente" por construção: o pior caso de regressão da Fase 7 é visual, nunca funcional.
2. **Design system evolui por tokens, nomes preservados.** `packages/ui/theme.css` troca valores (paleta Serena) e adiciona utilitários (gradientes, vidro, animações), sem renomear tokens — `/app` e `/admin` herdam a identidade nova compilando sem mudanças estruturais. Contraste AA verificado por script (`scripts/contrast-check.mjs`, 20 casos) — a paleta não é só estética, é testável.
3. **Gamificação não competitiva = arte determinística por usuário.** O jardim é um SVG gerado por PRNG semeado pelo id do usuário; cresce **apenas** com interações reais na plataforma (sessões concluídas, agendamentos, visitas, reflexões escritas). **Proibido por design:** qualquer entrada emocional ou métrica de saúde mental (plano §4) — não há como o jardim "medir" o paciente porque ele não recebe esse tipo de dado. Sem ranking/pontos: o retorno é a arte em si ("sem metas nem pontuações").
4. **Diário de reflexões com privacidade por padrão.** As anotações ficam somente no `localStorage` do dispositivo: não trafegam, não entram em prontuário, não viram dado clínico. A interface declara isso explicitamente. Trade-off aceito: anotações não sobrevivem a troca de dispositivo/sessão de navegador — coerente com "registros pessoais" do plano §5 e com o princípio de minimização da LGPD; sincronização exigiria modelo de dados clínico novo (fora do escopo da V1, plano-fonte §1.2).
5. **Estímulo é opt-in e o sistema operacional vence.** Sons (WebAudio gerado, sem assets) e tátil (`navigator.vibrate`) **nascem desligados**; animações ligam por padrão mas cedem a `prefers-reduced-motion` (efetivo = preferência do usuário E sistema sem reduced-motion), com degradação para um quadro estático da aurora — nunca uma tela vazia. `html[data-anim]` permite ao CSS cortar transições sem JS no caminho crítico.
6. **Orçamento de performance explícito (plano §7).** Canvas 2D (não WebGL) para o campo líquido: 6 orbes + 24–80 partículas (proporcional à área) + ≤6 ondas; DPR ≤ 1.75; pausa com aba oculta. O jardim é SVG (sem custo de canvas). View Transitions API com fallback: sem suporte ⇒ troca simples. Sem novas dependências no bundle.
7. **`/admin` não recebe arte.** Identidade nova apenas pela herança de tokens (plano §6); interações artísticas (canvas, jardim, sons, ondulação) existem só no `/app`.

## Consequências

- **Positivas:** risco de regressão funcional ≈ 0 (23/23 E2E verdes, 200 unit tests intactos); experiência coerente entre desktop/mobile pelo mesmo design system; acessibilidade verificável (contraste por script, reduced-motion global, toggles no perfil); o jardim é explicável ao paciente sem prometer nada terapêutico.
- **Negativas/trade-offs:** diário não sincroniza entre dispositivos (decisão 4); sons são sintetizados (timbre "digitar" próprio exigiria assets — pendência registrada); view-transition bloqueia input por ~400 ms durante a troca (comportamento do navegador; a degradação instantânea fica disponível ao desligar animações).
- **Evolução futura:** se o produto quiser jardim/diário multi-dispositivo, nasce um módulo `experience` de API com dado **não-clínico** e consentimento explícito — a separação atual deixa essa fronteira limpa.
