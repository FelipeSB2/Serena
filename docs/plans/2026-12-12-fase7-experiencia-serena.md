# Fase 7 — Experiência Serena (visual biofílica, interações orgânicas e jardim generativo)

> Plano-fonte: `download/Serena_Plano_de_Experiencia_Visual.md` (convertido do plano do usuário, 2026-12-12) — diretrizes visuais, interações e animações, gamificação artística, experiência do cliente/profissional, implementação técnica e requisitos gerais.
> Registro central: `docs/PROJECT.md` §1 (linha "7 — Experiência Serena"). Decisão estrutural: **ADR-0007**.
> Princípio norteador (plano §9): a interface é um **espaço digital acolhedor, vivo e agradável** — a interação é parte da experiência, não só um meio de acesso.

## 0. Objetivo e critério de saída

Transformar o `/app` (portal do paciente ConexãoBem) numa experiência visual diferenciada — **design biofílico, arte generativa, interações orgânicas e gamificação não competitiva** — preservando 100% da funcionalidade e da arquitetura existentes (plano §8). O `/admin` (psicóloga) apenas **renova a identidade visual** via tokens, sem interações artísticas (plano §6: produtividade primeiro).

**Critério de saída:** (1) todas as seções do plano implementadas no `/app`; (2) contraste WCAG 2.1 AA verificado por script (20/20 casos); (3) preferências de animação/sons/tátil funcionando com degradação calma (`prefers-reduced-motion` vence); (4) jardim generativo evoluindo **apenas** com interações reais na plataforma — nunca com métricas emocionais (plano §4); (5) E2E novo (`experience.spec.ts`) + suíte existente (19 specs) verdes; (6) zero mudança de API/banco (a experiência é client-side).

## 1. Ordem de implementação (dependências)

1. **F7.1 tokens** (`packages/ui/theme.css`) — paleta nova (azul profundo, sálvia, lavanda, pêssego, off-white), gradientes, vidro, animações; nomes de token preservados ⇒ os dois apps herdam sem retrabalho.
2. **F7.2 camada de experiência** (`apps/web-patient/src/experience/`) — settings (preferências), feedback (WebAudio + vibrate), liquid (canvas ambiente), press (ondulação/pressão), journal (diário local).
3. **F7.3 jardim generativo** (`experience/garden.tsx`) — SVG determinístico por usuário, crescendo com interações reais.
4. **F7.4 home reformulada** (§5 do plano) — saudação, próxima sessão em destaque, jardim, reflexões, atalhos.
5. **F7.5 `/reflexoes` + preferências no perfil** — diário com privacidade por design; toggles de experiência.
6. **F7.6 restilização do `/app`** — shell de vidro, telas de auth biofílicas, confirmação com folhas orgânicas; seletores E2E preservados.
7. **F7.7 `/admin`** — verificação da identidade nova + correção de cores fixas do gráfico de relatórios (e do token `block-orange` inexistente).
8. **F7.8 docs** — este plano, ADR-0007, registro central, status do MD-fonte.
9. **F7.9 validação** — pipeline + E2E completo + verificação visual (screenshots analisados por VLM).

## 2. Design tokens (F7.1)

- **Paleta (plano §2):** `primary #1E3A5F` (azul profundo) · `sage #B8C9B0` + `sage-soft/deep` · `lavender #B4A3D6` + soft · `peach #EFBD9E` + soft · `surface #FAF8F2` (off-white) · `cream #F9E7D7` (pêssego claro, cards destaque) · `deepblue #16283F` (vidro escuro). `ink #1E2A3D` / `ink-muted #5C6B82` (tinta azulada).
- **Contraste:** `scripts/contrast-check.mjs` valida 20 pares (texto/fundo, botões, blocos, acentos) — todos ≥ AA (4.5:1 corpo; 3:1 decorativo grande). `alert` escurecido para `#B3502F` (4.21→aprovado).
- **Utilitários novos:** `bg-gradient-aurora` (sálvia→lavanda→pêssego), `bg-gradient-ocean` (azul→teal profundo), `bg-glass`/`-strong`/`-deep` (transparências + blur), `ring-glass`, `text-gradient-ocean`.
- **Animações (tokens `--animate-*`):** `rise` (entrada de página), `bloom` (brotar com overshoot), `float`, `drift`, `breathe` — curvas `--ease-spring`/`--ease-out-soft`. Guard global de `prefers-reduced-motion` no base layer.
- **View transitions:** `::view-transition-old/new(root)` com "brotar" orgânico (escala + border-radius animado); `html[data-anim="off"]` zera a duração.
- **Compatibilidade:** nomes de token existentes mantidos (`block-green` agora é tom sálvia etc.) — ambos os SPAs compilam sem mudanças estruturais. Logo passa a usar `var(--color-primary)` (sem hex fixo).

## 3. Camada de experiência (F7.2) — `apps/web-patient/src/experience/`

- **`settings.tsx`** — `ExperienceProvider` + `useExperience()`: `{animations, sounds, haptics}` persistidos em `localStorage` (`cb:experience-settings`); **padrão calmo: sons e tátil DESLIGADOS** (plano §8 "evitar estímulos excessivos"). `effectiveAnimations = animations && !prefers-reduced-motion` — **o sistema operacional vence** (aviso visível no perfil quando reduz movimento). Espelha `html[data-anim]` para o CSS.
- **`feedback.ts`** — sons gerados por WebAudio (pentatônica C, envelope pianíssimo, ~0.035–0.055 de ganho; **sem assets**) + `navigator.vibrate` curto. Delegação global: um listener dá retorno a `button/a/[role=switch]/summary`. API: `feedback('tap'|'success'|'navigation'|'error')`.
- **`liquid.tsx`** — `LiquidField`: canvas fixo atrás do conteúdo (plano §2 gradientes dinâmicos + §3 líquido): 6 orbes aurora que deriva/respirem, partículas (24–80, proporcional à área) seguindo **campo vetorial pseudo-curl** e reagindo ao movimento do ponteiro ("correnteza"), **ondas concêntricas no toque** + impulso radial nas partículas vizinhas (pressão de superfície). Desempenho (§7): Canvas 2D sem assets, DPR ≤ 1.75, `document.hidden` pausa quadros, **degrada para um quadro estático** sem animações. Ondas máx. 6 simultâneas.
- **`press.ts`** — `useLiquidPress()`: ondulação radial no ponto do toque dentro do elemento (WAAPI, 620 ms) — pressão de superfície líquida em botões/cards/nav. Complemento CSS `.press-spring` (cede `scale(0.96)` e volta com curva de mola).
- **`journal.ts`** — diário local: `useSyncExternalStore` + evento custom + `storage` (sincroniza entre abas). **Privacidade por design:** nada sai do dispositivo (§5 "registros pessoais").

## 4. Jardim generativo (F7.3) — gamificação artística (plano §4)

- **Não competitivo:** sem ranking, pontos ou recompensas — a arte é o retorno. Rótulo explícito: "cresce com você… sem metas nem pontuações".
- **Determinístico:** PRNG (mulberry32) semeado pelo id do usuário — o jardim é dele e não se reorganiza ao crescer (plantas novas só se acrescentam).
- **Nutrientes (interações REAIS, nunca emocionais):** base 2 + sessões `COMPLETED` + agendamentos ativos (máx. 3) + dias de visita ao app (máx. 5) ⇒ crescimento 0–12 (3–15 plantas). **Cada reflexão escrita nasce uma lavanda flutuante** (máx. 7) — "momentos de reflexão" do plano §4.
- **Render:** SVG puro (leve, não compete com o canvas por orçamento de §7): chão em duas camadas + grama, caules bézier com folhas, flores com pétalas radiais variadas (4–9 pétalas, escala 0.62–1.34, inclinação), bruma respirando, esporos à deriva. `animate-bloom` escalonado no nascimento.

## 5. Home e telas (F7.4–F7.6)

- **Home (§5):** saudação "Olá, {nome}!" + período do dia; **hero "Próxima sessão"** (gradiente ocean, contagem regressiva "amanhã/em N dias", vidro interno) quando existe; saldo em card de vidro; CTA agendar; **Seu jardim**; **Reflexões** (última anotação + atalho); demais atendimentos; atalhos (4, agora com Reflexões); pacotes da clínica. Todas as funções da F2/F3 preservadas (mesmas queries).
- **`/reflexoes`:** editor (2000 caracteres), lista cronológica, apagar; aviso de privacidade em destaque; link de volta ao jardim.
- **Perfil:** card **"Experiência"** com 3 toggles (animações/sons/tátil) + nota quando o SO reduz movimento.
- **Shell:** header e nav inferiores de vidro; item ativo com pílula `gradient-ocean` e mola; ondulação no toque; som de navegação opcional; montagem do `LiquidField` inclusive em rotas públicas (acolhimento começa antes do login).
- **Auth (entrar/criar-conta/esqueci/redefinir/verificar):** cards de vidro com elevação sobre a aurora; labels/headings preservados (E2E).
- **Confirmação de agendamento:** aurora local + **folhas orgânicas flutuando** (referência visual do usuário: "confete" de folhas, não geométrico) + anel que brota + `feedback('success')`.

## 6. `/admin` (F7.7) — identidade sem arte

- Sidebar e botões herdaram o azul profundo via tokens (produtividade intacta — plano §6). Sem canvas, sem jardim, sem sons.
- Correções de dívida visual: gráfico de relatórios com cores fixas verdes antigas → paleta atual (`#1F7A50` linha/área, `#1E3A5F` pontos); `bg-block-orange` (classe inexistente — bug silencioso) → token real `bg-block-peach` + texto com contraste.

## 7. Acessibilidade e requisitos gerais (plano §8)

- Toda navegação/ação continua utilizável com animações desligadas (modo estático: aurora em um quadro, troca de rota instantânea).
- `prefers-reduced-motion` respeitado globalmente (CSS) e na camada de experiência (JS) — **o SO vence** a preferência do app.
- Foco visível, `aria-current`, `role="img"` no jardim, labels pareados por id — padrões WCAG 2.1 AA das fases anteriores mantidos.
- Consistência desktop/mobile: mesmo design system; nav inferior com `safe-area-inset-bottom`.

## 8. Validação (F7.9)

- Pipeline: `format:check` ✓ · `lint` ✓ · `typecheck` ✓ · **200 testes unit** ✓ · `arch` ✓ · `build`/`build:web` ✓.
- E2E: **23/23 verdes** (19 existentes + 4 novos em `experience.spec.ts`: jardim na home, reflexões persistentes, lavanda por reflexão, preferências com `html[data-anim]`).
- Verificação visual (screenshots desktop 1280×900 e mobile 390×844, analisados por VLM): orbes aurora, hero, jardim orgânico, vidro legível, nav íntegra — achados corrigidos no ciclo (jardim com mais variação, gradiente mais profundo, dias passados legíveis, vidro do nav em 78%+blur para não vazar texto).
- Cenário real no banco dev: paciente de demonstração com pacote pago (confirmação pela profissional), créditos e agendamento futuro — gerado por `scripts/visual-scenario.mjs` (uso pontual da sessão).

## 9. Pendências e próximos passos

- **Sons:** apenas gerados por osciladores (sem library/áudio profissional) — se a marca quiser timbres próprios, trocar `feedback.ts` por samples curtos.
- **PWA/offline e notificações push** continuam fora do escopo (como em todo o projeto).
- O MD-fonte (`download/Serena_Plano_de_Experiencia_Visual.md`) foi atualizado com o status de implementação por seção.
