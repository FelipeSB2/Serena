# Runbook — Repositório GitHub privado

> **Objetivo:** tornar o GitHub (`github.com/<conta>/psicomanager`, **privado**) a fonte da verdade
> do código, substituindo entregas por arquivo (zip). O sandbox de desenvolvimento continua sendo o
> ambiente de execução/teste; o repositório guarda histórico, decisões e roda o CI.
>
> **Por que privado:** o produto trata de dados sensíveis de saúde mental (LGPD). Até não haver
> decisão explícita de open source, o padrão é acesso restrito.

## Estado atual

- O monorepo já é um repositório git completo, com histórico limpo (commits convencionais) e
  **auditoria de segredos feita** (nenhum `.env` no histórico; única credencial no CI é a
  dev/test `psico:psico` do docker-compose, pública por natureza).
- O workflow de CI (`.github/workflows/ci.yml`) é autocontido — não precisa de secrets
  customizados; roda sozinho no primeiro push para `main`.
- O sandbox **não tem** `gh` CLI nem token GitHub. A conexão de rede com github.com foi
  verificada e funciona.

## O que é preciso do usuário (uma única vez)

1. Criar o repositório vazio no GitHub: **New repository → nome `psicomanager` → Private →
   sem** README/licença/.gitignore (o repo já tem tudo; inicializar criaria histórico divergente).
2. Gerar um **fine-grained personal access token** para o push:
   Settings → Developer settings → Fine-grained tokens → Generate new token
   - Repository access: **Only select repositories** → o `psicomanager` recém-criado
   - Permissions: **Contents → Read and write** (nada mais)
   - Expiry: o mais curto que acomode a sessão (7 dias é suficiente)
3. Enviar nesta conversa: a **URL do repo** (ex.: `https://github.com/usuario/psicomanager`) e o
   **token**.

> Segurança do token: escopo único, repo único, curto prazo. Ele será usado apenas no comando de
> push (via URL efêmera, não salvo no `git config`) e pode ser revogado logo em seguida em
> Settings → Developer settings → Fine-grained tokens. Se preferir, crie o token, faça você mesmo
> o push e nunca compartilhe o valor com o agente — os comandos exatos estão na seção abaixo.

## O que o agente executa (transparente e auditável)

```bash
cd /home/z/my-project/psicomanager
git remote add origin https://github.com/<usuario>/psicomanager.git
# push com token efêmero (não fica salvo em lugar nenhum):
git push https://<token>@github.com/<usuario>/psicomanager.git main:main
# grava o remote sem credencial para usos futuros (o agente pedirá token novo quando precisar):
git branch --set-upstream-to=origin/main main 2>/dev/null || true
```

Verificação pós-push: `git ls-remote origin` mostra `main` no mesmo SHA local; a aba
**Actions** do repo executa CI (verify + security + container) no primeiro push.

## Fluxo contínuo (a partir daí)

1. Trabalho acontece no sandbox (código em `/home/z/my-project/psicomanager`, testes e API no ar).
2. Cada unidade de trabalho vira commit local com mensagem convencional (`feat:`, `fix:`, `docs:`).
3. Ao fim da sessão (ou a cada marco), push para `origin/main` — mesma mecânica do token.
4. O CI do GitHub é a validação independente do que rodou no sandbox.

## Alternativa sem token para o agente

Se você não quiser compartilhar o token: crie o repo, e o agente gera um **bundle** completo
(`git bundle create psicomanager.bundle main`) em `download/`; você clona dele localmente
(`git clone psicomanager.bundle psicomanager`) e pusha com suas credenciais. Perde a
automação, mantém o histórico íntegro.
