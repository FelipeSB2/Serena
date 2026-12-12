import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F1.6 — módulo `catalog` (M04): modelos de pacote por tenant, version, snapshot
 * `PackageTerms` imutável e visibilidade do catálogo (paciente só vê ACTIVE).
 * Nota: o seed cria os modelos demo "Essencial"/"Completo" — os testes usam
 * "Pacote Teste" e filtram eventos por templateId.
 * Plano: docs/plans/2026-12-10-fase1-catalog.md
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-a@serena.local';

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
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    base,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    async post(path: string, body: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
    async get(path: string, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, { headers: jar?.header() ?? {} });
      jar?.capture(res);
      return res;
    },
    async patch(path: string, body: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
  };
}

async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. A',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  return jar;
}

async function patientSession(s: Awaited<ReturnType<typeof start>>) {
  await s.post('/v1/auth/register', {
    name: 'Paciente Catálogo',
    email: 'paciente.catalogo@exemplo.com',
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.post(
    '/v1/auth/login',
    { email: 'paciente.catalogo@exemplo.com', password: SENHA_NOVA },
    jar,
  );
  return jar;
}

const PACOTE_TESTE = {
  name: 'Pacote Teste',
  description: 'Criado no teste',
  sessions: 4,
  sessionDurationMin: 50,
  totalPriceCents: 80000,
  validityDays: 90,
};

describe('CATALOG F1.6 — seed dos modelos demo (Pronto quando do M04)', () => {
  it('seed cria "Essencial" e "Completo" idempotentes; psicóloga lista tudo', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const list = (await (await s.get('/v1/packages', jar)).json()) as {
      items: Array<{ name: string; version: number; status: string }>;
    };
    const names = list.items.map((t) => t.name).sort();
    expect(names).toEqual(['Completo', 'Essencial']);
    expect(list.items.every((t) => t.version === 1)).toBe(true);

    // 2ª execução do seed → nada novo.
    await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: EMAIL_PRO,
      displayName: 'Dra. A',
      password: SENHA_INICIAL,
    });
    const list2 = (await (await s.get('/v1/packages', jar)).json()) as { items: unknown[] };
    expect(list2.items).toHaveLength(2);
  });
});

describe('CATALOG F1.6 — CRUD pela psicóloga (M04)', () => {
  it('create → 201 + PackageTerms de origem + evento no outbox', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const res = await s.post('/v1/packages', PACOTE_TESTE, jar);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { templateId: string; terms: { templateVersion: number } };
    expect(body.templateId).toBeTruthy();
    expect(body.terms.templateVersion).toBe(1);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ payload: { change: string; templateId: string } }>(
      `SELECT payload FROM platform.outbox WHERE type = 'PackageTemplateChanged.v1' AND payload->>'templateId' = $1`,
      [body.templateId],
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]!.payload.change).toBe('created');
  });

  it('nome duplicado no tenant → 409; sessões=0 barrada no boundary → 400', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    await s.post('/v1/packages', PACOTE_TESTE, jar);
    const dup = await s.post('/v1/packages', { ...PACOTE_TESTE, name: 'PACOTE TESTE' }, jar);
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { code: string }).code).toBe('TEMPLATE_NAME_TAKEN');

    const bad = await s.post(
      '/v1/packages',
      { ...PACOTE_TESTE, name: 'Zero Sessões', sessions: 0 },
      jar,
    );
    expect(bad.status).toBe(400); // validação do boundary (invariantes cobertas em unit)
  });

  it('update incrementa version; paciente NÃO vê inativo; activate re-publica', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const created = await s.post('/v1/packages', PACOTE_TESTE, jar);
    const id = ((await created.json()) as { templateId: string }).templateId;

    const patched = await s.patch(
      `/v1/packages/${id}`,
      { totalPriceCents: 90000, expectedVersion: 1 },
      jar,
    );
    expect(patched.status).toBe(200);
    const terms = (await patched.json()) as {
      template: { templateVersion: number; totalPriceCents: number };
    };
    expect(terms.template.templateVersion).toBe(2);
    expect(terms.template.totalPriceCents).toBe(90000);

    const stale = await s.patch(`/v1/packages/${id}`, { name: 'Tarde', expectedVersion: 1 }, jar);
    expect(stale.status).toBe(422); // VERSION_CONFLICT (RULE_VIOLATION)

    const off = await s.post(`/v1/packages/${id}/deactivate`, { expectedVersion: 2 }, jar);
    expect(off.status).toBe(200);

    // Paciente só vê ativos.
    const pJar = await patientSession(s);
    const patientList = (await (await s.get('/v1/packages', pJar)).json()) as {
      items: Array<{ id: string }>;
    };
    expect(patientList.items.every((t) => t.id !== id)).toBe(true);
    const patientTerms = await s.get(`/v1/packages/${id}/terms`, pJar);
    expect(patientTerms.status).toBe(404);

    const on = await s.post(`/v1/packages/${id}/activate`, { expectedVersion: 3 }, jar);
    expect(on.status).toBe(200);
    const patientListAfter = (await (await s.get('/v1/packages', pJar)).json()) as {
      items: Array<{ id: string }>;
    };
    expect(patientListAfter.items.some((t) => t.id === id)).toBe(true);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ payload: { change: string } }>(
      `SELECT payload FROM platform.outbox WHERE type = 'PackageTemplateChanged.v1' AND payload->>'templateId' = $1 ORDER BY created_at`,
      [id],
    );
    expect(events.rows.map((r) => r.payload.change)).toEqual([
      'created',
      'updated',
      'deactivated',
      'activated',
    ]);
  });

  it('vazamento de tenant: modelo de outro profissional → 404 neutro', async () => {
    const s = await start();
    const jarA = await professionalSession(s);
    const created = await s.post('/v1/packages', PACOTE_TESTE, jarA);
    const id = ((await created.json()) as { templateId: string }).templateId;

    await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: 'psicologa-b@serena.local',
      displayName: 'Dra. B',
      password: SENHA_INICIAL,
    });
    const jarB = new CookieJar();
    const login = await s.post(
      '/v1/auth/login',
      { email: 'psicologa-b@serena.local', password: SENHA_INICIAL },
      jarB,
    );
    const b = (await login.json()) as { changeToken: string };
    await s.post(
      '/v1/auth/password/initial-change',
      { changeToken: b.changeToken, newPassword: SENHA_NOVA },
      jarB,
    );

    const leak = await s.get(`/v1/packages/${id}/terms`, jarB);
    expect(leak.status).toBe(404);
    const leakPatch = await s.patch(`/v1/packages/${id}`, { name: 'X' }, jarB);
    expect(leakPatch.status).toBe(404);
  });
});
