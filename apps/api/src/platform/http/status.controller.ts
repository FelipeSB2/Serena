import { Controller, Get } from '@nestjs/common';

/**
 * Índice legível da API em `GET /` (para humanos e health checks de HTTP simples;
 * a API em si é JSON). Mantido estático de propósito: não consulta dependências —
 * para liveness/readiness use `/healthz` e `/readyz`.
 */
@Controller()
export class StatusController {
  @Get()
  status(): string {
    return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PsicoManager API</title>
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
  code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .85em; background: #f0f4f8; padding: .1em .35em; border-radius: .25em; }
  a { color: #0b69a3; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .badge { display: inline-block; font-size: .8rem; padding: .15rem .6rem; border-radius: 1rem; }
  .ok { background: #e3f7e8; color: #1e6b37; }
  footer { color: #7b8794; font-size: .8rem; margin-top: 1.5rem; }
</style>
</head>
<body>
<main>
  <h1>PsicoManager API <span>· monólito modular</span></h1>
  <p class="desc">Gerenciamento de atendimentos psicológicos: pacotes, pagamentos, créditos e agendamentos.
  Esta página é um índice para humanos — as respostas da API são JSON (RFC 9457 em erros).</p>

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
    </table>
  </section>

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
}
