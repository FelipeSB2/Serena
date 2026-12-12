import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { Pool } from 'pg';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import { TOKENS, FixedClock } from '../modules/shared-kernel/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F4.2 — módulo `dashboard` (M13): indicadores reais, relatórios e CSV.
 * Cenário REAL de ponta a ponta: grade + créditos + 2 agendamentos futuros +
 * compra (pendente → confirmada). Indicadores conferem com contagem SQL direta.
 */
const kit = createKit();
// Relógio fixo ancorado no agora real (livre de Date.now() no corpo do teste).
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-dash@serena.local';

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

interface Dash {
  summary: {
    appointmentsToday: number;
    appointmentsNext7Days: number;
    activePatients: number;
    purchasesPendingPayment: number;
    activePackages: number;
    expiringPackages: number;
    walletCredits: number;
    overdueSessionsCount: number;
  };
  upcoming: Array<{ appointmentId: string; patientName: string }>;
  overdue: Array<{ appointmentId: string }>;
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
  const call = async (
    method: string,
    path: string,
    jar: CookieJar | undefined,
    body?: unknown,
    headers?: Record<string, string>,
  ) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}), ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    jar?.capture(res);
    return res;
  };
  return {
    base,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    call,
  };
}

type S = Awaited<ReturnType<typeof start>>;

async function professionalSession(s: S) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Dash',
    password: SENHA_INICIAL,
    timezone: 'America/Sao_Paulo',
  });
  const jar = new CookieJar();
  const login = await s.call('POST', '/v1/auth/login', jar, {
    email: EMAIL_PRO,
    password: SENHA_INICIAL,
  });
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.call('POST', '/v1/auth/password/initial-change', jar, {
    changeToken,
    newPassword: SENHA_NOVA,
  });
  const me = (await (await s.call('GET', '/v1/auth/me', jar)).json()) as {
    actor: { professionalId: string };
  };
  return { jar, professionalId: me.actor.professionalId };
}

async function patientSession(s: S, proJar: CookieJar, name = 'Maria Dash') {
  const email = 'maria.dash@exemplo.com';
  await s.call('POST', '/v1/patients', proJar, { fullName: name, email });
  await s.call('POST', '/v1/auth/register', undefined, { name, email, password: SENHA_NOVA });
  const jar = new CookieJar();
  await s.call('POST', '/v1/auth/login', jar, { email, password: SENHA_NOVA });
  const claim = await s.call('POST', '/v1/patients', jar, { fullName: name });
  expect(claim.status).toBe(201);
  const { patientId } = (await claim.json()) as { patientId: string };
  return { jar, patientId };
}

async function putGridRules(s: S, jar: CookieJar) {
  const rules: Array<{ weekday: number; startMinute: number; endMinute: number }> = [];
  for (let wd = 0; wd <= 6; wd++) {
    rules.push({ weekday: wd, startMinute: 480, endMinute: 720 });
    rules.push({ weekday: wd, startMinute: 840, endMinute: 1080 });
  }
  expect((await s.call('PUT', '/v1/availability/rules', jar, { rules })).status).toBe(200);
}

function localDateInDays(days: number): string {
  const t = new Date(apiClock.now().getTime() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(t);
}

async function firstFreeSlot(s: S, jar: CookieJar, daysAhead: number) {
  const date = localDateInDays(daysAhead);
  const res = await s.call('GET', `/v1/availability/slots?date=${date}&durationMin=50`, jar);
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    slots: Array<{ time: string; start: string; available: boolean }>;
  };
  const free = body.slots.find((x) => x.available);
  if (!free) throw new Error(`sem slot livre em ${date}`);
  return free.start;
}

async function getDashboard(s: S, jar: CookieJar): Promise<Dash> {
  const res = await s.call('GET', '/v1/dashboard', jar);
  expect(res.status).toBe(200);
  return (await res.json()) as Dash;
}

async function sqlCount(text: string): Promise<number> {
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  try {
    const { rows } = await pool.query<{ n: number }>(text);
    return Number(rows[0]?.n ?? 0);
  } finally {
    await pool.end();
  }
}

describe('DASHBOARD F4.2 — indicadores, relatórios e CSV (M13, somente leitura)', () => {
  it('cenário real: indicadores conferem com contagem SQL; relatórios e CSV íntegros', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { jar: patientJar, patientId } = await patientSession(s, jar);
    await putGridRules(s, jar);

    // Créditos de cortesia + 2 agendamentos futuros (dentro de 7 dias)
    expect(
      (
        await s.call('POST', '/v1/credits/manual-adjust', jar, {
          patientId,
          quantity: 2,
          reason: 'Dash',
        })
      ).status,
    ).toBe(201);
    const starts = [await firstFreeSlot(s, patientJar, 2), await firstFreeSlot(s, patientJar, 3)];
    for (const start of starts) {
      const res = await s.call(
        'POST',
        '/v1/appointments',
        patientJar,
        { startsAt: start, durationMin: 50 },
        { 'idempotency-key': `dash-${start}` },
      );
      expect(res.status).toBe(201);
    }

    // Compra pendente (pacote curto: 2 sessões, validade 1 dia)
    expect(
      (
        await s.call('POST', '/v1/packages', jar, {
          name: 'Dash Curto',
          sessions: 2,
          sessionDurationMin: 50,
          totalPriceCents: 20000,
          validityDays: 1,
        })
      ).status,
    ).toBe(201);
    const templates = (await (await s.call('GET', '/v1/packages', patientJar)).json()) as {
      items: Array<{ id: string; name: string; version: number }>;
    };
    const tpl = templates.items.find((t) => t.name === 'Dash Curto')!;
    const buy = await s.call('POST', '/v1/patients/me/purchases', patientJar, {
      templateId: tpl.id,
      acceptedTemplateVersion: tpl.version,
    });
    expect(buy.status).toBe(201);
    const { payment } = (await buy.json()) as { payment: { id: string } };

    // Pendente: funil de pagamentos visível no painel
    const pending = await getDashboard(s, jar);
    expect(pending.summary.purchasesPendingPayment).toBe(1);
    expect(pending.summary.activePackages).toBe(0);

    // Confirma → ativa a compra (dispatcher) e concede créditos
    expect((await s.call('POST', `/v1/payments/${payment.id}/confirm`, jar)).status).toBe(200);
    await s.dispatcher.dispatchBatch();

    const dash = await getDashboard(s, jar);
    // Conferência SQL direta (o mesmo critério de cada indicador)
    expect(dash.summary.appointmentsToday).toBe(
      await sqlCount(
        `SELECT count(*)::int AS n FROM scheduling.appointments WHERE professional_id='${professionalId}' AND status <> 'CANCELLED' AND (starts_at AT TIME ZONE 'America/Sao_Paulo')::date = (now() AT TIME ZONE 'America/Sao_Paulo')::date`,
      ),
    );
    expect(dash.summary.appointmentsNext7Days).toBeGreaterThanOrEqual(2);
    expect(dash.summary.activePatients).toBe(1);
    expect(dash.summary.purchasesPendingPayment).toBe(0);
    expect(dash.summary.activePackages).toBe(1);
    expect(dash.summary.expiringPackages).toBe(1); // validade 1 dia ≤ 7 dias
    expect(dash.summary.walletCredits).toBe(
      await sqlCount(
        `SELECT coalesce(sum(available),0)::int AS n FROM credits.credit_lots WHERE professional_id='${professionalId}'`,
      ),
    );
    expect(dash.summary.overdueSessionsCount).toBe(0); // fluxo saudável
    expect(dash.upcoming.length).toBeGreaterThanOrEqual(2);
    expect(dash.upcoming.every((u) => u.patientName === 'Maria Dash')).toBe(true);
    expect(dash.overdue).toEqual([]);

    // Relatório de atendimentos (json + csv)
    const from = new Date(apiClock.now().getTime() - 86_400_000).toISOString();
    const to = new Date(apiClock.now().getTime() + 8 * 86_400_000).toISOString();
    const rep = await s.call('GET', `/v1/reports/appointments?from=${from}&to=${to}`, jar);
    expect(rep.status).toBe(200);
    const repBody = (await rep.json()) as {
      items: Array<{ patientName: string; status: string }>;
    };
    expect(repBody.items.length).toBeGreaterThanOrEqual(2);
    expect(repBody.items.every((i) => i.patientName === 'Maria Dash')).toBe(true);

    const csv = await s.call(
      'GET',
      `/v1/reports/appointments?from=${from}&to=${to}&format=csv`,
      jar,
    );
    expect(csv.status).toBe(200);
    expect(csv.headers.get('content-type')).toContain('text/csv');
    // BOM no fio (bytes EF BB BF — fetch.text() descarta o BOM por spec).
    const csvBytes = new Uint8Array(await csv.arrayBuffer());
    expect([csvBytes[0], csvBytes[1], csvBytes[2]]).toEqual([0xef, 0xbb, 0xbf]);
    const csvText = new TextDecoder('utf-8').decode(csvBytes.subarray(3));
    expect(csvText).toContain('Paciente;'); // cabeçalho pt-BR com ;
    expect(csvText).toContain('Maria Dash');

    // Relatório financeiro (json + csv): a confirmação aparece com pacote e valor
    const fin = await s.call('GET', `/v1/reports/financial?from=${from}&to=${to}`, jar);
    const finBody = (await fin.json()) as {
      items: Array<{ packageName: string; amountCents: number; patientName: string }>;
    };
    expect(finBody.items).toHaveLength(1);
    expect(finBody.items[0]!.packageName).toBe('Dash Curto');
    expect(finBody.items[0]!.amountCents).toBe(20000);

    const finCsv = await s.call(
      'GET',
      `/v1/reports/financial?from=${from}&to=${to}&format=csv`,
      jar,
    );
    const finCsvText = new TextDecoder('utf-8').decode(
      new Uint8Array(await finCsv.arrayBuffer()).subarray(3),
    );
    expect(finCsvText).toContain('R$'); // 200,00 formatado pt-BR
    expect(finCsvText).toContain('Dash Curto');
  });

  it('paciente não acessa indicadores nem relatórios (403/401)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const { jar: patientJar } = await patientSession(s, jar);
    expect((await s.call('GET', '/v1/dashboard', undefined)).status).toBe(401);
    expect((await s.call('GET', '/v1/dashboard', patientJar)).status).toBe(403);
    expect((await s.call('GET', '/v1/reports/appointments', patientJar)).status).toBe(403);
    expect((await s.call('GET', '/v1/reports/financial', patientJar)).status).toBe(403);
  });
});
