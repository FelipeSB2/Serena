import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F6.5 (§13.1) — intrusão básica: payloads de injeção SQL são DADO inerte
 * (borda Zod + queries parametrizadas em toda a persistência — nunca
 * concatenação), login não contorna a senha e os cookies de sessão saem com
 * as flags de segurança (ADR-0005 §2). A matriz de autorização (papéis ×
 * endpoints) e o IDOR/vazamento de tenant são cobertos pelos testes de cada
 * módulo; a cadeia de audit e o rate limit por IP, em audit.int e
 * hardening.int.
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.forRoot({
        databaseUrl: process.env.TEST_DATABASE_URL!,
        port: 0,
        logLevel: 'silent',
        jobsEnabled: false,
        outboxPollMs: 20,
        notificationsPollMs: 20,
        emailDriver: 'memory' as const,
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
      } as never),
    ],
  })
    .overrideProvider(NOTIFICATION_TOKENS.CHANNEL)
    .useValue(new InMemoryEmailChannel())
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    base,
    async post(path: string, body?: unknown) {
      return fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    },
    async get(path: string, cookie: string) {
      return fetch(`${base}${path}`, { headers: { cookie } });
    },
  };
}

const SQLI_NAME = "Robert'); DROP TABLE patients; --";
const EMAIL = 'intrusao@serena.local';
const PASSWORD = 'SenhaForte#2026';

describe('PLATFORM F6.5 — intrusão básica (injeção, login, cookies)', () => {
  it('payload de SQLi no cadastro é armazenado como dado inerte', async () => {
    const s = await start();

    const register = await s.post('/v1/auth/register', {
      name: SQLI_NAME,
      email: EMAIL,
      password: PASSWORD,
    });
    expect(register.status).toBe(201);

    // A tabela-alvo do payload continua existindo (nada foi executado).
    const tables = await kit.pool.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'patients' AND tablename = 'patients'`,
    );
    expect(tables.rowCount).toBe(1);

    // Login com SENHA injetada não contorna a autenticação.
    const bypass = await s.post('/v1/auth/login', {
      email: EMAIL,
      password: "' OR '1'='1",
    });
    expect(bypass.status).toBe(401);

    // Login legítimo funciona e o nome malicioso volta literal (parametrizado).
    const login = await s.post('/v1/auth/login', { email: EMAIL, password: PASSWORD });
    expect(login.status).toBe(200);
    const access = (login.headers.getSetCookie?.() ?? [])
      .find((c) => c.startsWith('serena_access='))
      ?.split(';')[0];
    expect(access).toBeDefined();
    const me = await s.get('/v1/auth/me', access!);
    expect(me.status).toBe(200);
    expect(((await me.json()) as { user: { name: string } }).user.name).toBe(SQLI_NAME);
  });

  it('cookies de sessão saem HttpOnly + SameSite=None + Secure (ADR-0005 §2)', async () => {
    const s = await start();
    await s.post('/v1/auth/register', {
      name: 'Flags Cookie',
      email: 'flags@serena.local',
      password: PASSWORD,
    });
    const login = await s.post('/v1/auth/login', {
      email: 'flags@serena.local',
      password: PASSWORD,
    });
    expect(login.status).toBe(200);
    const cookies = login.headers.getSetCookie?.() ?? [];
    expect(cookies.length).toBeGreaterThanOrEqual(2); // access + refresh
    for (const cookie of cookies) {
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=None/i);
      expect(cookie).toMatch(/Secure/i);
    }
  });
});
