/**
 * Página de índice em `GET /` — HTML estático para humanos (a API em si é JSON).
 * `renderStatusPage(true)` inclui a seção de ferramentas do sandbox (envio p/ GitHub),
 * disponível apenas quando SANDBOX_TOOLS_ENABLED=true.
 */
export function renderStatusPage(toolsEnabled: boolean): string {
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Serena API</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 2.5rem 1.25rem; font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    background: #f4f5f7; color: #1f2933; line-height: 1.55;
  }
  main { max-width: 46rem; margin: 0 auto; }
  h1 { font-size: 1.5rem; margin: 0 0 .25rem; }
  h1 span { color: #52606d; font-weight: 400; font-size: 1rem; }
  p.desc { margin-top: 0; color: #52606d; }
  section { background: #fff; border: 1px solid #d9e2ec; border-radius: .5rem; padding: 1rem 1.25rem; margin: 1rem 0; }
  h2 { font-size: 1rem; margin: 0 0 .5rem; color: #323f4b; }
  table { border-collapse: collapse; width: 100%; font-size: .9rem; }
  th, td { text-align: left; padding: .45rem .5rem; border-bottom: 1px solid #e4e7eb; vertical-align: top; }
  th { color: #52606d; font-weight: 600; white-space: nowrap; }
  code, pre { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .85em; background: #f0f4f8; }
  code { padding: .1em .35em; border-radius: .25em; }
  a { color: #0b69a3; text-decoration: none; }
  a:hover { text-decoration: underline; }
  footer { color: #7b8794; font-size: .8rem; margin-top: 1.5rem; }
  label { display: block; font-size: .85rem; color: #323f4b; margin: .6rem 0 .15rem; font-weight: 600; }
  input[type=text], input[type=password] {
    width: 100%; padding: .5rem .6rem; border: 1px solid #cbd2d9; border-radius: .35rem; font-size: .9rem;
    font-family: inherit; background: #fff;
  }
  input:focus { outline: 2px solid #0b69a3; outline-offset: 0; border-color: #0b69a3; }
  button {
    margin-top: .9rem; padding: .55rem 1.4rem; border: 0; border-radius: .35rem; cursor: pointer;
    background: #0b69a3; color: #fff; font-size: .95rem; font-weight: 600;
  }
  button:disabled { background: #9aa5b1; cursor: wait; }
  .hint { font-size: .78rem; color: #7b8794; margin-top: .25rem; }
  .security { font-size: .78rem; color: #1e6b37; background: #e3f7e8; border-radius: .35rem; padding: .5rem .7rem; margin-top: .8rem; }
  #gh-result { margin-top: .8rem; font-size: .85rem; white-space: pre-wrap; display: none; padding: .6rem .7rem; border-radius: .35rem; }
  #gh-result.ok { display: block; background: #e3f7e8; color: #1e6b37; }
  #gh-result.erro { display: block; background: #ffe9e9; color: #8c2f2f; }
  #repo-status { font-size: .82rem; color: #52606d; margin: .3rem 0 0; }
</style>
</head>
<body>
<main>
  <h1>Serena API <span>· monólito modular</span></h1>
  <p class="desc">Gerenciamento de atendimentos psicológicos: pacotes, pagamentos, créditos e agendamentos.
  Esta página é um índice para humanos — as respostas da API são JSON (RFC 9457 em erros).</p>

  <section>
    <h2>Interfaces (ConexãoBem)</h2>
    <table>
      <tr><th><a href="/app">Portal do Paciente</a></th><td>Área do paciente (M15) — mobile-first: sessões, pacotes, agendamento.</td></tr>
      <tr><th><a href="/admin">Painel da Psicóloga</a></th><td>Área administrativa (M16) — agenda, pacientes, pacotes, relatórios.</td></tr>
    </table>
  </section>

  <section>
    <h2>Saúde</h2>
    <table>
      <tr><th><a href="/healthz">GET /healthz</a></th><td>Liveness — o processo responde.</td></tr>
      <tr><th><a href="/readyz">GET /readyz</a></th><td>Readiness — banco de dados acessível.</td></tr>
    </table>
  </section>

  <section>
    <h2>Autenticação (F1.1)</h2>
    <table>
      <tr><th>POST /v1/auth/register</th><td>Cadastro de conta (name, email, password).</td></tr>
      <tr><th>POST /v1/auth/login</th><td>Login; define cookies HttpOnly de sessão.</td></tr>
      <tr><th>GET /v1/auth/me</th><td>Dados da sessão atual (requer autenticação).</td></tr>
      <tr><th>POST /v1/auth/refresh</th><td>Renova o access token (rotação de refresh).</td></tr>
      <tr><th>POST /v1/auth/logout</th><td>Encerra a sessão.</td></tr>
      <tr><th>POST /v1/auth/password/forgot</th><td>Dispara e-mail de redefinição (driver console/memory).</td></tr>
      <tr><th>POST /v1/auth/password/reset</th><td>Redefine a senha com o token do e-mail.</td></tr>
      <tr><th>POST /v1/auth/password/change</th><td>Troca de senha autenticada.</td></tr>
      <tr><th>POST /v1/auth/email/verify</th><td>Confirma o e-mail com o token enviado no cadastro (F1.2).</td></tr>
      <tr><th>POST /v1/auth/email/verify/resend</th><td>Reenvia o e-mail de verificação (neutro, com cooldown).</td></tr>
    </table>
  </section>
${
  toolsEnabled
    ? `
  <section>
    <h2>Enviar para o GitHub (ferramenta do sandbox)</h2>
    <p id="repo-status">carregando estado do repositório local…</p>
    <form id="gh-push" autocomplete="off">
      <label for="gh-url">URL do repositório (privado)</label>
      <input type="text" id="gh-url" placeholder="https://github.com/usuario/serena" spellcheck="false">
      <label for="gh-branch">Branch</label>
      <input type="text" id="gh-branch" value="main" spellcheck="false">
      <label for="gh-token">Personal access token (fine-grained, Contents: read &amp; write)</label>
      <input type="password" id="gh-token" placeholder="github_pat_…" autocomplete="new-password" spellcheck="false">
      <div class="hint">Gere em GitHub → Settings → Developer settings → Fine-grained tokens. Validade curta recomendada.</div>
      <button type="submit" id="gh-btn">Enviar para o GitHub</button>
      <div class="security">A chave é usada apenas neste envio: não é gravada em arquivo, log ou configuração do
      git, e o campo é limpo imediatamente após o uso. Nada fica salvo no servidor — para um novo envio, cole a chave de novo.</div>
      <div id="gh-result" role="status"></div>
    </form>
    <script>
    (function () {
      "use strict";
      var urlInput = document.getElementById("gh-url");
      var result = document.getElementById("gh-result");
      var btn = document.getElementById("gh-btn");

      // Estado do checkout local (sem segredos).
      fetch("/sandbox/github/status").then(function (r) {
        if (!r.ok) throw new Error("status indisponível");
        return r.json();
      }).then(function (s) {
        var commits = s.lastCommits.map(function (c) { return c.sha + " " + c.subject; }).join(" · ");
        document.getElementById("repo-status").textContent =
          "Repositório local: branch " + s.branch + " @ " + s.sha +
          (s.dirtyCount ? " · " + s.dirtyCount + " alteração(ões) não commitada(s)" : " · working tree limpo") +
          (commits ? " · últimos: " + commits : "");
      }).catch(function () {
        document.getElementById("repo-status").textContent = "repositório local não configurado";
      });

      // Conveniência: guarda APENAS a URL (não é segredo) para o próximo envio.
      try { urlInput.value = localStorage.getItem("serena:gh-url") || ""; } catch (e) {}
      urlInput.addEventListener("change", function () {
        try { localStorage.setItem("serena:gh-url", urlInput.value); } catch (e) {}
      });

      function show(cls, text) {
        result.className = cls;
        result.textContent = text;
      }

      document.getElementById("gh-push").addEventListener("submit", function (ev) {
        ev.preventDefault();
        var tokenInput = document.getElementById("gh-token");
        var body = {
          remoteUrl: urlInput.value.trim(),
          branch: document.getElementById("gh-branch").value.trim() || "main",
          token: tokenInput.value
        };
        if (!body.remoteUrl || !body.token) {
          show("erro", "Preencha a URL do repositório e o token.");
          return;
        }
        btn.disabled = true;
        btn.textContent = "Enviando…";
        show("ok", "push em andamento (o primeiro envio pode levar alguns segundos)…");
        fetch("/sandbox/github/push", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body)
        }).then(function (r) {
          return r.json().then(function (j) { return { ok: r.ok, j: j }; });
        }).then(function (out) {
          if (out.ok) {
            show("ok", "Push confirmado: " + out.j.branch + " @ " + out.j.localSha.slice(0, 10) +
              " está no remoto (" + out.j.durationMs + " ms).");
          } else {
            var det = out.j && out.j.details && out.j.details.gitOutput
              ? "\\n" + String(out.j.details.gitOutput).split("\\n").slice(0, 6).join("\\n") : "";
            show("erro", "Falhou (" + (out.j && out.j.code ? out.j.code : "erro") + "): " +
              (out.j && out.j.title ? out.j.title : "sem detalhes") + det);
          }
        }).catch(function () {
          show("erro", "Falha de rede ao chamar a API.");
        }).finally(function () {
          // A chave some da página imediatamente após o uso.
          tokenInput.value = "";
          body.token = "";
          btn.disabled = false;
          btn.textContent = "Enviar para o GitHub";
        });
      });
    })();
    </script>
  </section>
`
    : ''
}
  <section>
    <h2>Exemplo</h2>
    <table>
      <tr>
        <td colspan="2"><code>curl -i -X POST localhost:3000/v1/auth/register -H 'content-type: application/json' -d '{"name":"Paciente Teste","email":"voce@exemplo.com","password":"uma-senha-bem-longa"}'</code></td>
      </tr>
    </table>
  </section>

  <footer>Estado do projeto e decisões: <code>docs/PROJECT.md</code> e <code>docs/adr/</code> no repositório.</footer>
</main>
</body>
</html>`;
}
