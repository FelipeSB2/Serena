import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import { TOKENS } from '../modules/shared-kernel/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { FixedClock } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F3.2 — módulo `cancellation-policy` (M10): superfície HTTP da política
 * versionada. A tabela exaustiva do `evaluate` (iniciador × antecedência ×
 * tipo, bordas 23h59/24h00/24h01) vive no unit test; aqui cobrimos GET/PUT,
 * versionamento, invariante admin=RETURN, evento e guarda de papel.
 */
const kit = createKit();
// Relógio da API fixo mas ANCORADO no agora real (guard de sessão consulta now() do banco).
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-policy@serena.local';

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

class CookieJar {
  private readonly cookies = new Map<string, string>();
  capture(res: Response): void {
    const raw = res.headers.getSetCookie?.() ?? [];
    for (const line of raw) {
      const pair = line.split(';')[0] ?? '';
      const eq = pair.indexOf('=');
      this.cookies.set(pair.slice(0, eq).trim(), decodeURIComponent(pair.slice(eq + 1)));
    }
  }
  header(): Record<string, string> {
    if (this.cookies.size === 0) return {};
    return { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
  }
}

function baseConfig() {
  return {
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
  };
}

async function start() {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(baseConfig())],
  })
    .overrideProvider(NOTIFICATION_TOKENS.CHANNEL)
    .useValue(new InMemoryEmailChannel())
    .overrideProvider(TOKENS.CLOCK)
    .useValue(apiClock)
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    base,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    async post(path: string, body?: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
    async put(path: string, body?: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
    async get(path: string, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, { headers: jar?.header() ?? {} });
      jar?.capture(res);
      return res;
    },
  };
}

async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Policy',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
    actor: { professionalId: string };
  };
  return { jar, professionalId: me.actor.professionalId };
}

async function patientSession(s: Awaited<ReturnType<typeof start>>, jar: CookieJar) {
  await s.post('/v1/patients', { fullName: 'Maria Pol', email: 'maria.pol@exemplo.com' }, jar);
  await s.post('/v1/auth/register', {
    name: 'Maria Pol',
    email: 'maria.pol@exemplo.com',
    password: SENHA_NOVA,
  });
  const patientJar = new CookieJar();
  await s.post(
    '/v1/auth/login',
    { email: 'maria.pol@exemplo.com', password: SENHA_NOVA },
    patientJar,
  );
  await s.post('/v1/patients', { fullName: 'Maria Pol' }, patientJar);
  return patientJar;
}

describe('CANCELLATION-POLICY F3.2 — política versionada (M10)', () => {
  it('GET sem linha: defaults com version 0 e isDefault=true', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const res = await s.get('/v1/cancellation-policy', jar);
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      policy: {
        version: number;
        windowHours: number;
        lateCancelOutcome: string;
        noShowOutcome: string;
        adminCancelOutcome: string;
        rescheduleWindowHours: number;
      };
      isDefault: boolean;
    };
    expect(body.isDefault).toBe(true);
    expect(body.policy).toEqual({
      version: 0,
      windowHours: 24,
      lateCancelOutcome: 'CONSUME',
      noShowOutcome: 'CONSUME',
      adminCancelOutcome: 'RETURN',
      rescheduleWindowHours: 24,
    });
  });

  it('PUT persiste (version 1) e o segundo PUT faz bump (version 2)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);

    const first = await s.put('/v1/cancellation-policy', { windowHours: 48 }, jar);
    expect(first.status).toBe(200);
    expect(((await first.json()) as { policy: { version: number } }).policy.version).toBe(1);

    const second = await s.put(
      '/v1/cancellation-policy',
      { lateCancelOutcome: 'RETURN', rescheduleWindowHours: 12 },
      jar,
    );
    expect(second.status).toBe(200);
    const body = (await second.json()) as {
      policy: { version: number; windowHours: number; lateCancelOutcome: string };
    };
    expect(body.policy.version).toBe(2);
    expect(body.policy.windowHours).toBe(48); // merge sobre a vigente
    expect(body.policy.lateCancelOutcome).toBe('RETURN');

    const stored = (await (await s.get('/v1/cancellation-policy', jar)).json()) as {
      policy: { version: number };
      isDefault: boolean;
    };
    expect(stored.policy.version).toBe(2);
    expect(stored.isDefault).toBe(false);
  });

  it('invariante: adminCancelOutcome=CONSUME é rejeitado (422 ADMIN_OUTCOME_IMMUTABLE)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const res = await s.put('/v1/cancellation-policy', { adminCancelOutcome: 'CONSUME' }, jar);
    expect([400, 422]).toContain(res.status);
    const problem = (await res.json()) as { code?: string };
    expect(problem.code).toBe('ADMIN_OUTCOME_IMMUTABLE');
  });

  it('CancellationPolicyChanged.v1 vai ao outbox na mesma transação', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    await s.put('/v1/cancellation-policy', { windowHours: 72 }, jar);
    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'CancellationPolicyChanged.v1'`,
    );
    expect(events.rows).toHaveLength(1);
    expect((events.rows[0]!.payload as { windowHours: number }).windowHours).toBe(72);
  });

  it('paciente não lê nem escreve a política (403)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const patientJar = await patientSession(s, jar);
    expect((await s.get('/v1/cancellation-policy', patientJar)).status).toBe(403);
    expect((await s.put('/v1/cancellation-policy', { windowHours: 10 }, patientJar)).status).toBe(
      403,
    );
  });
});
