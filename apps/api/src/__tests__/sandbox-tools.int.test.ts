import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import type { AppConfig } from '../platform/config/config';
import { configureApp } from '../platform/http/configure-app';

const exec = promisify(execFile);

/**
 * Testes HTTP das ferramentas do sandbox (composition root):
 *  - desligadas (SANDBOX_TOOLS_ENABLED=false → padrão): rotas NÃO existem (404) e a
 *    página de status não exibe a seção de envio;
 *  - ligadas sem repo válido: 404 SANDBOX_REPO_NOT_CONFIGURED;
 *  - ligadas com repo válido: validação de entrada (400) SEM jamais ecoar o token;
 *  - GET /sandbox/github/status expõe estado do checkout sem segredos.
 * O push real para GitHub é executado ao vivo no ambiente sandbox (não aqui —
 * sem dependência de rede/credenciais no CI; a mecânica do git é coberta em
 * platform/sandbox/__tests__/github-push.int.test.ts).
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA = 'cavalo-rosa-quadro-lampada';

const baseConfig = (over: Partial<AppConfig> = {}): AppConfig => ({
  databaseUrl: process.env.TEST_DATABASE_URL!,
  port: 0,
  logLevel: 'silent',
  jobsEnabled: false,
  outboxPollMs: 20,
  notificationsPollMs: 20,
  emailDriver: 'memory',
  sessionTtlMin: 20,
  refreshTtlDays: 30,
  resetTokenTtlMin: 60,
  resetResendCooldownSec: 120,
  emailVerificationTtlMin: 1440,
  emailVerificationResendCooldownSec: 120,
  totpEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  totpChallengeTtlMin: 5,
  totpIssuer: 'Serena',
  initialChangeTtlMin: 15,
  fieldEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  appBaseUrl: 'http://front-teste.local',
  sandboxToolsEnabled: false,
  sandboxRepoPath: '',
  purchasePendingExpiryDays: 7,
  reminderLeadHours: 24,
  purchaseNearExpiryLeadDays: 7,
  autoCloseGraceHours: 72,
  autoClosePollMs: 900_000,
  termsVersion: 1,
  privacyPolicyVersion: 1,
  rateLimitIpMax: 50,
  rateLimitIpWindowSec: 60,
  outboxRetentionDays: 7,
  processedEventsRetentionDays: 30,
  notificationsRetentionDays: 90,
  ...over,
});

let app: INestApplication | undefined;
let work: string | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
  if (work) {
    await rm(work, { recursive: true, force: true });
    work = undefined;
  }
});

async function start(config: AppConfig): Promise<string> {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(config)],
  }).compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  return `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
}

/** Checkout git mínimo e válido para os testes (um commit, branch main). */
async function makeRepo(): Promise<string> {
  work = await mkdtemp(path.join(tmpdir(), 'serena-sandbox-http-'));
  const repo = path.join(work, 'repo');
  await exec('git', ['init', '-b', 'main', repo]);
  await exec('git', ['-C', repo, 'config', 'user.email', 't@t.local']);
  await exec('git', ['-C', repo, 'config', 'user.name', 'T']);
  await writeFile(path.join(repo, 'a.txt'), 'a');
  await exec('git', ['-C', repo, 'add', '.']);
  await exec('git', ['-C', repo, 'commit', '-m', 'init']);
  return repo;
}

describe('ferramentas do sandbox via HTTP', () => {
  it('desligadas (padrão): rota de push não existe e a página não tem a seção', async () => {
    const base = await start(baseConfig());

    const push = await fetch(`${base}/sandbox/github/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        remoteUrl: 'https://github.com/u/r',
        token: 'ghp_qualquercoisa',
        branch: 'main',
      }),
    });
    expect(push.status).toBe(404);
    expect(((await push.json()) as { code: string }).code).toBe('NOT_FOUND');

    const status = await fetch(`${base}/sandbox/github/status`);
    expect(status.status).toBe(404);

    const page = await (await fetch(`${base}/`)).text();
    expect(page).toContain('Serena API'); // página normal…
    expect(page).not.toContain('/sandbox/github'); // …sem a seção de ferramentas
  });

  it('ligadas sem SANDBOX_REPO_PATH: 404 SANDBOX_REPO_NOT_CONFIGURED', async () => {
    const base = await start(baseConfig({ sandboxToolsEnabled: true, sandboxRepoPath: '' }));
    const res = await fetch(`${base}/sandbox/github/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remoteUrl: 'https://github.com/u/r', token: 'ghp_qualquercoisa' }),
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { code: string }).code).toBe('SANDBOX_REPO_NOT_CONFIGURED');
  });

  it('ligadas: corpo inválido → 400 INVALID_BODY sem ecoar o token', async () => {
    const repo = await makeRepo();
    const base = await start(baseConfig({ sandboxToolsEnabled: true, sandboxRepoPath: repo }));
    const TOKEN = 'github_pat_TokenQueNaoDeveAparecer';

    const badUrl = await fetch(`${base}/sandbox/github/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ remoteUrl: 'https://evil.com/u/r', token: TOKEN, branch: 'main' }),
    });
    expect(badUrl.status).toBe(400);
    const body = await badUrl.text();
    expect(body).not.toContain(TOKEN);
    expect(body).toContain('SANDBOX_BAD_REMOTE');

    const badToken = await fetch(`${base}/sandbox/github/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        remoteUrl: 'https://github.com/u/r',
        token: "to'ken",
        branch: 'main',
      }),
    });
    expect(badToken.status).toBe(400);
    expect(((await badToken.json()) as { code: string }).code).toBe('SANDBOX_BAD_TOKEN');
  });

  it('status expõe branch/SHA/commits do checkout sem nenhum segredo', async () => {
    const repo = await makeRepo();
    const base = await start(baseConfig({ sandboxToolsEnabled: true, sandboxRepoPath: repo }));
    const res = await fetch(`${base}/sandbox/github/status`);
    expect(res.status).toBe(200);
    const status = (await res.json()) as {
      branch: string;
      sha: string;
      dirtyCount: number;
      lastCommits: { sha: string; subject: string }[];
    };
    expect(status.branch).toBe('main');
    expect(status.sha).toMatch(/^[0-9a-f]{12}$/);
    expect(status.dirtyCount).toBe(0);
    expect(status.lastCommits).toHaveLength(1);
    expect(status.lastCommits[0]!.subject).toBe('init');
  });

  it('página com ferramentas ligadas contém o formulário de envio', async () => {
    const repo = await makeRepo();
    const base = await start(baseConfig({ sandboxToolsEnabled: true, sandboxRepoPath: repo }));
    const page = await (await fetch(`${base}/`)).text();
    expect(page).toContain('id="gh-push"');
    expect(page).toContain('/sandbox/github/status');
  });

  it('registrar/login continua funcionando (sanidade do composition root)', async () => {
    const base = await start(baseConfig({ sandboxToolsEnabled: true, sandboxRepoPath: '/tmp' }));
    const reg = await fetch(`${base}/v1/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Paciente', email: 'p@exemplo.com', password: SENHA }),
    });
    expect(reg.status).toBe(201);
  });
});
