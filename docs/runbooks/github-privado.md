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
3. **NÃO envie o token no chat** — use a interface de envio (abaixo).

## Interface de envio (caminho primário — a chave nunca passa pelo chat)

A página de status do sandbox (`GET /`, visível no Painel de Preview) tem a seção
**"Enviar para o GitHub (ferramenta do sandbox)"** quando `SANDBOX_TOOLS_ENABLED=true`
(padrão no `.env` do sandbox; `false` em qualquer outro lugar):

1. Abra o preview e role até a seção; o estado do repositório local (branch, SHA, últimos
   commits, mudanças não commitadas) aparece automaticamente.
2. Preencha a **URL do repositório**, a **branch** (`main`) e cole o **token** no campo senha.
3. Clique em **Enviar para o GitHub**. A resposta confirma o SHA no remoto (`ls-remote`
   pós-push); erros comuns (repo não existe, token sem permissão, branch divergiu) voltam
   com a saída do git sanitizada.

**Modelo de segurança da credencial** (`apps/api/src/platform/sandbox/github-push.ts`):

- O token existe apenas em memória durante a requisição e dentro de um script
  `credential helper` (modo 0700) num diretório temporário 0700 — removido no `finally`,
  mesmo em erro ou timeout. **Nada é gravado**: nem arquivo, nem `.git/config`, nem log,
  nem resposta (saída do git é sanitizada; validação rejeita ecoar o campo).
- O token nunca aparece em `argv` de processo algum (visível em `/proc/PID/cmdline`), nem em
  variáveis de ambiente — por isso não usamos URL `https://token@…` nem `GIT_ASKPASS` inline.
- Charset do token restrito a `[A-Za-z0-9_]` (PATs GitHub reais): impossível escapar do
  helper; URL restrita a `https://github.com/<owner>/<repo>` sem userinfo; branch validada
  contra injeção de opções; push **sem** `--force`, com verificação de SHA pós-push.
- Helpers de credencial do ambiente são desativados durante o push (`credential.helper=`
  reseta a lista) para que nenhum chaveiro local grave o token.
- Auditoria forense executada (2026-12-10): após push de teste com credencial falsa — zero
  ocorrências do token em arquivos do workspace, log da API, `.git/config`, `/tmp` e
  `cmdline`/`environ` de processos vivos.
- Por que não salvar criptografado: qualquer chave de descriptografia precisaria viver nos
  mesmos arquivos (ou ser reapresentada a cada uso) — persistir não adiciona segurança real
  aqui; uso efêmero + re-paste é o modelo honesto.

> Se o painel de preview não estiver aberto (processos são reiniciados a cada mensagem),
> peça ao agente para reativá-lo (`scripts/run-api.sh`).

> Segurança do token: escopo único, repo único, curto prazo. Após usar pela interface, revogue
> quando quiser em Settings → Developer settings → Fine-grained tokens. O token também nunca é
> enviado ao agente — a interface é o único caminho recomendado.

## O papel do agente (transparente e auditável)

O agente **não precisa mais do token**: trabalho → commits locais → o usuário (ou o próprio

> agente, via interface no preview, se o usuário preferir colar a chave lá na sua presença) faz o
> push pela página de status. Se for necessário um push por linha de comando, o agente usa a
> MESMA mecânica do executor (credential helper efêmero) — nunca token na URL, que vazaria em
> `/proc/PID/cmdline`.

Verificação pós-push: a própria interface confere o SHA (`ls-remote`); a aba **Actions** do repo
executa CI (verify + security + container) no primeiro push.

## Fluxo contínuo (a partir daí)

1. Trabalho acontece no sandbox (código em `/home/z/my-project/psicomanager`, testes e API no ar).
2. Cada unidade de trabalho vira commit local com mensagem convencional (`feat:`, `fix:`, `docs:`).
3. Ao fim da sessão (ou a cada marco), push para o GitHub pela interface — o agente avisa quando
   há commits novos a enviar.
4. Backup local automático: `scripts/refresh-bundle.sh` atualiza `download/psicomanager.bundle`
   (histórico completo) — já recuperou o projeto inteiro de um recycle do sandbox (P-11).
5. O CI do GitHub é a validação independente do que rodou no sandbox.

## Alternativa sem interface

Se preferir não usar a interface: o agente gera um **bundle** completo
(`scripts/refresh-bundle.sh` → `download/psicomanager.bundle`); você clona dele localmente
(`git clone psicomanager.bundle psicomanager`) e pusha com suas credenciais. Perde a
automação, mantém o histórico íntegro.
