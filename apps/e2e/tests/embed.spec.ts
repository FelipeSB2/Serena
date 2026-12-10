import { test, expect, type Page, type Frame } from '@playwright/test';
import http from 'node:http';

/**
 * Regressão do bug do preview embutido (sessão 8): o painel de preview do sandbox
 * renderiza a aplicação dentro de um iframe — contexto third-party. O navegador
 * NÃO anexa cookies `SameSite=Lax` em contexto third-party, então logo após o
 * login o `/me` dava 401 e a SPA voltava para a tela de login "instantaneamente".
 * A política de cookies agora é `SameSite=None; Secure` (ADR-0005 §2); este spec
 * reproduz o cenário do usuário: página em `localhost` (site A) com iframe da
 * aplicação em `127.0.0.1` (site B) — cross-site de propósito.
 */

const EMBED_PORT = 3210;
const APP_ORIGIN = 'http://127.0.0.1:3100';
const EMBED_ORIGIN = `http://localhost:${EMBED_PORT}`; // host diferente = cross-site

let server: http.Server;

test.beforeAll(async () => {
  server = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(
      '<!doctype html><html><body style="margin:0">' +
        '<iframe name="app" ' +
        `src="${APP_ORIGIN}/app/entrar" ` +
        'style="width:100vw;height:100vh;border:0"></iframe>' +
        '</body></html>',
    );
  });
  await new Promise<void>((resolve) => server.listen(EMBED_PORT, 'localhost', resolve));
});

test.afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function iframeOf(page: Page): Promise<Frame> {
  const frame = page.frame({ name: 'app' });
  expect(frame, 'iframe da aplicação deve existir').toBeTruthy();
  return frame!;
}

async function loginInsideFrame(frame: Frame, email: string) {
  await frame.getByLabel('E-mail').fill(email);
  await frame.getByLabel('Senha', { exact: true }).fill('Embed#Test-2026ok');
  await frame.locator('button[type="submit"], button:has-text("Entrar")').first().click();
  // Se os cookies NÃO forem anexados em third-party, o reload() pós-login faz /me 401
  // e a guarda redireciona para /entrar — o waitForURL abaixo falha em /app/entrar... não:
  // /app/entrar também casa com /\/app/, então a checagem real é o NOT 'entrar' adiante.
  await frame.waitForURL(/\/app/, { timeout: 15_000 });
  await frame.waitForTimeout(700); // assenta o reload() do pós-login
}

test('login em iframe third-party (preview embutido) mantém a sessão', async ({
  page,
  request,
}) => {
  const email = `embed-${Date.now()}@test.serena`;
  const registered = await request.post('/v1/auth/register', {
    data: { name: 'Embra Preview', email, password: 'Embed#Test-2026ok' },
  });
  expect(registered.status()).toBe(201);

  await page.goto(EMBED_ORIGIN + '/');
  const frame = await iframeOf(page);

  await loginInsideFrame(frame, email);

  // 1) Após o login (com o reload() que faz /me), deve estar na home, não no login.
  // A home saúda com o primeiro nome (firstName): "Olá, Embra!".
  expect(frame.url()).not.toContain('entrar');
  await expect(frame.getByRole('heading', { name: /^Olá, Embra!/ })).toBeVisible();

  // 2) Carga completa (F5) dentro do iframe: cookies precisam ser anexados ao /me
  //    num documento novo em contexto third-party — forma mais forte da regressão.
  await frame.evaluate(() => {
    location.reload();
  });
  await frame.waitForLoadState('networkidle').catch(() => {});
  await frame.waitForTimeout(700);
  expect(frame.url()).not.toContain('entrar');
  await expect(frame.getByRole('heading', { name: /^Olá, Embra!/ })).toBeVisible();
});
