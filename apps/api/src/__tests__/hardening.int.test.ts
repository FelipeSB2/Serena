import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Client, Pool } from 'pg';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/tokens';
import { RetainEvents } from '../platform/jobs/retain-events';
import { migrate } from '../modules/shared-kernel/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F6.4 — hardening do platform: rate limit por IP nas rotas de autenticação
 * (P-06), request_id na trilha de audit via ALS (dívida da F4.1), retenção do
 * outbox/processed_events/envios (P-05) e migração INCREMENTAL com checksums
 * iguais ao "do zero".
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-hard@serena.local';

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

function baseConfig(overrides?: Record<string, unknown>) {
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
    ...overrides,
  };
}

async function start(overrides?: Record<string, unknown>) {
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(baseConfig(overrides) as never)],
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
    async post(path: string, body?: unknown, jar?: CookieJar, headers?: Record<string, string>) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(jar?.header() ?? {}),
          ...(headers ?? {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      jar?.capture(res);
      return res;
    },
    async get(path: string, jar?: CookieJar, headers?: Record<string, string>) {
      const res = await fetch(`${base}${path}`, {
        headers: { ...(jar?.header() ?? {}), ...(headers ?? {}) },
      });
      jar?.capture(res);
      return res;
    },
  };
}

type S = Awaited<ReturnType<typeof start>>;

async function professionalSession(s: S) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Hard',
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

describe('PLATFORM F6.4 — hardening (rate limit IP, request_id, retenção, incremental)', () => {
  it('rate limit por IP: estoura com 429 problem+json + Retry-After; rotas normais seguem', async () => {
    const s = await start({ rateLimitIpMax: 5, rateLimitIpWindowSec: 60 });
    await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: EMAIL_PRO,
      displayName: 'Dra. Hard',
      password: SENHA_INICIAL,
    });

    // 5 tentativas de login errado (mesmo IP): as 4 primeiras passam, a 6ª vira 429.
    let last: Response | undefined;
    for (let i = 0; i < 6; i += 1) {
      last = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: 'errada-total' });
    }
    expect(last!.status).toBe(429);
    const body = (await last!.json()) as { code: string; status: number; requestId: string };
    expect(body.code).toBe('RATE_LIMITED');
    expect(body.status).toBe(429);
    expect(body.requestId).toMatch(/^[\w-]{8,64}$/);
    const retryAfter = Number(last!.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThanOrEqual(1);
    expect(retryAfter).toBeLessThanOrEqual(60);

    // x-request-id aceito e ecoado (8–64 [\w-]).
    const echo = await s.get('/v1/auth/me', undefined, { 'x-request-id': 'fixo-req-id-123' });
    expect(echo.headers.get('x-request-id')).toBe('fixo-req-id-123');

    // Rota fora da lista sensível não é limitada (mesmo IP).
    const health = await s.get('/healthz');
    expect(health.status).toBe(200);
  });

  it('request_id chega à trilha de audit via ALS (coluna antes NULL)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);

    // Cria um paciente e ajusta créditos (ação instrumentada) com request-id fixo no header.
    await s.post('/v1/patients', { fullName: 'Ana Audit', email: 'ana.audit@exemplo.com' }, jar);
    const list = await s.get('/v1/patients?q=Ana', jar);
    const patientId = ((await list.json()) as { items: Array<{ id: string }> }).items[0]!.id;
    const adjust = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 2, reason: 'Teste F6.4' },
      jar,
      { 'x-request-id': 'audit-req-id-42' },
    );
    expect(adjust.status).toBe(201);

    const rows = await kit.pool.query<{ request_id: string | null }>(
      `SELECT request_id FROM audit.audit_log WHERE action = 'credits.lot.adjusted' ORDER BY occurred_at DESC LIMIT 1`,
    );
    expect(rows.rows[0]?.request_id).toBe('audit-req-id-42');
  });

  it('retenção apaga só o vencido: PUBLISHED antigo, processed antigo, SENT antigo', async () => {
    // Linhas velhas (fora da retenção) e novas — o job deve levar só as velhas.
    await kit.pool.query(
      `INSERT INTO platform.outbox (id, type, tenant_id, payload, occurred_at, status, attempts, next_attempt_at, published_at, created_at)
        VALUES ('01987654-1000-7000-8000-000000000001', 'Fake.v1', NULL, '{}', now(), 'PUBLISHED', 0, now(), now() - interval '30 days', now() - interval '30 days')`,
    );
    await kit.pool.query(
      `INSERT INTO platform.outbox (id, type, tenant_id, payload, occurred_at, status, attempts, next_attempt_at, published_at, created_at)
        VALUES ('01987654-1000-7000-8000-000000000002', 'Fake.v1', NULL, '{}', now(), 'PUBLISHED', 0, now(), now(), now())`,
    );
    await kit.pool.query(
      `INSERT INTO platform.outbox (id, type, tenant_id, payload, occurred_at, status, attempts, next_attempt_at, created_at)
        VALUES ('01987654-1000-7000-8000-000000000003', 'Fake.v1', NULL, '{}', now(), 'PENDING', 0, now(), now() - interval '30 days')`,
    );
    await kit.pool.query(
      `INSERT INTO platform.processed_events (event_id, handler, processed_at)
        VALUES ('01987654-2000-7000-8000-000000000001', 'fake.old', now() - interval '60 days'),
               ('01987654-2000-7000-8000-000000000002', 'fake.new', now())`,
    );
    await kit.pool.query(
      `INSERT INTO notifications.notifications (id, channel, recipient, template_key, payload, dedupe_key, send_at, status, attempts, next_attempt_at, sent_at, created_at)
        VALUES
         ('01987654-3000-7000-8000-000000000001', 'EMAIL', 'velho@exemplo.com', 'x.y', '{}', 'old-1', now(), 'SENT', 1, now(), now() - interval '200 days', now() - interval '200 days'),
         ('01987654-3000-7000-8000-000000000002', 'EMAIL', 'novo@exemplo.com', 'x.y', '{}', 'new-1', now(), 'SENT', 1, now(), now(), now())`,
    );

    const report = await new RetainEvents(kit.uow, {
      outboxRetentionDays: 7,
      processedEventsRetentionDays: 30,
      notificationsRetentionDays: 90,
    }).execute();

    expect(report).toEqual({
      outboxDeleted: 1,
      processedEventsDeleted: 1,
      notificationsDeleted: 1,
    });

    const outbox = await kit.pool.query(
      `SELECT status, count(*)::int AS n FROM platform.outbox GROUP BY status`,
    );
    expect(outbox.rows.find((r) => r.status === 'PUBLISHED')?.n).toBe(1);
    expect(outbox.rows.find((r) => r.status === 'PENDING')?.n).toBe(1);

    const processed = await kit.pool.query(
      `SELECT count(*)::int AS n FROM platform.processed_events`,
    );
    expect(processed.rows[0]?.n).toBe(1);

    const notifs = await kit.pool.query(
      `SELECT count(*)::int AS n FROM notifications.notifications`,
    );
    expect(notifs.rows[0]?.n).toBe(1);
  });

  it('migração incremental: fronteira na última migração com checksums iguais ao do-zero', async () => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    // eslint-disable-next-line no-restricted-syntax
    const suffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
    const dbA = `serena_mig_a_${suffix}`; // do-zero, uma tacada
    const dbB = `serena_mig_b_${suffix}`; // incremental: penúltima → completa
    const admin = new Client({
      host: url.hostname,
      port: Number(url.port),
      user: url.username,
      password: url.password,
      database: 'postgres',
    });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbA}`);
    await admin.query(`CREATE DATABASE ${dbB}`);
    const urlFor = (db: string) =>
      `${url.protocol}//${url.username}:${url.password}@${url.hostname}:${url.port}/${db}`;
    try {
      const modulesRoot = resolve(__dirname, '../modules');

      // A: do zero em uma execução (referência de checksums).
      const poolA = new Pool({ connectionString: urlFor(dbA), max: 2 });
      const fromZero = await migrate(poolA, modulesRoot);
      expect(fromZero.applied.length).toBeGreaterThanOrEqual(20);
      const last = fromZero.applied[fromZero.applied.length - 1]!;
      const checksumsA = await poolA.query<{ id: string; checksum: string }>(
        `SELECT id, checksum FROM platform.schema_migrations ORDER BY id`,
      );
      await poolA.end();

      // B: incremental — até a penúltima, depois completa a última.
      const poolB = new Pool({ connectionString: urlFor(dbB), max: 2 });
      const first = await migrate(poolB, modulesRoot, { to: last });
      expect(first.applied.length).toBe(fromZero.applied.length - 1);
      expect(first.applied).not.toContain(last);
      const second = await migrate(poolB, modulesRoot);
      expect(second.applied).toEqual([last]);
      const checksumsB = await poolB.query<{ id: string; checksum: string }>(
        `SELECT id, checksum FROM platform.schema_migrations ORDER BY id`,
      );
      // Checksums do incremental == do zero (mesma árvore, caminhos diferentes).
      expect(checksumsB.rows).toEqual(checksumsA.rows);
      // Reexecução é no-op.
      const again = await migrate(poolB, modulesRoot);
      expect(again.applied).toEqual([]);
      await poolB.end();
    } finally {
      await admin.query(`DROP DATABASE ${dbA} WITH (FORCE)`);
      await admin.query(`DROP DATABASE ${dbB} WITH (FORCE)`);
      await admin.end();
    }
  });
});
