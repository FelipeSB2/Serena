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
 * F3.1 — módulo `availability` (M08): superfície HTTP de regras semanais,
 * settings, time-off, bloqueios e a grade de horários do dia. O fuso do
 * profissional semeado é o default (America/Sao_Paulo, UTC-3) — os asserts de
 * horário usam instantes UTC derivados dele.
 */
const kit = createKit();
// Relógio da API fixo mas ANCORADO no agora real (o guard de sessão consulta
// now() do banco — ver nota do credits.int.test.ts).
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-avail@serena.local';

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
    displayName: 'Dra. Avail',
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

async function patientInTenant(
  s: Awaited<ReturnType<typeof start>>,
  jar: CookieJar,
): Promise<CookieJar> {
  await s.post('/v1/patients', { fullName: 'Maria Avail', email: 'maria.avail@exemplo.com' }, jar);
  await s.post('/v1/auth/register', {
    name: 'Maria Avail',
    email: 'maria.avail@exemplo.com',
    password: SENHA_NOVA,
  });
  const patientJar = new CookieJar();
  await s.post(
    '/v1/auth/login',
    { email: 'maria.avail@exemplo.com', password: SENHA_NOVA },
    patientJar,
  );
  const claim = await s.post('/v1/patients', { fullName: 'Maria Avail' }, patientJar);
  expect(claim.status).toBe(201);
  return patientJar;
}

/** Data local (SP) daqui a N dias, formatada YYYY-MM-DD no fuso da profissional. */
function localDateInDays(days: number): string {
  const t = new Date(apiClock.now().getTime() + days * 86_400_000);
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  return dtf.format(t);
}

interface SlotView {
  time: string;
  start: string;
  available: boolean;
  reason: string;
}

describe('AVAILABILITY F3.1 — regras, settings, time-off, bloqueios e grade (M08)', () => {
  it('PUT/GET rules: round-trip com HH:MM derivados; substituição é total (PUT vazio limpa)', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);

    const put = await s.put(
      '/v1/availability/rules',
      {
        rules: [
          { weekday: 1, startMinute: 480, endMinute: 720 },
          { weekday: 1, startMinute: 840, endMinute: 1080 },
        ],
      },
      jar,
    );
    expect(put.status).toBe(200);
    const saved = (await put.json()) as {
      items: Array<{ weekday: number; start: string; end: string }>;
    };
    expect(saved.items).toHaveLength(2);
    expect(saved.items[0]).toMatchObject({ weekday: 1, start: '08:00', end: '12:00' });

    const get = await s.get('/v1/availability/rules', jar);
    const listed = (await get.json()) as { items: unknown[] };
    expect(listed.items).toHaveLength(2);

    // PUT vazio = conjunto vazio (substituição total).
    await s.put('/v1/availability/rules', { rules: [] }, jar);
    const cleared = (await (await s.get('/v1/availability/rules', jar)).json()) as {
      items: unknown[];
    };
    expect(cleared.items).toHaveLength(0);
  });

  it('PUT rules com sobreposição no mesmo dia é 422/400 com código estável', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const res = await s.put(
      '/v1/availability/rules',
      {
        rules: [
          { weekday: 1, startMinute: 480, endMinute: 780 },
          { weekday: 1, startMinute: 720, endMinute: 1080 },
        ],
      },
      jar,
    );
    expect([400, 422]).toContain(res.status);
    const problem = (await res.json()) as { code?: string };
    expect(problem.code).toBe('RULES_OVERLAP');
  });

  it('settings: default sem linha; PUT persiste e volta com os 4 campos', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);

    const before = (await (await s.get('/v1/availability/settings', jar)).json()) as {
      settings: Record<string, number>;
    };
    expect(before.settings).toEqual({
      slotStepMin: 30,
      interSessionGapMin: 15,
      minLeadHours: 24,
      maxLeadDays: 60,
    });

    const put = await s.put(
      '/v1/availability/settings',
      { slotStepMin: 20, minLeadHours: 12 },
      jar,
    );
    expect(put.status).toBe(200);
    const after = (await (await s.get('/v1/availability/settings', jar)).json()) as {
      settings: Record<string, number>;
    };
    expect(after.settings).toEqual({
      slotStepMin: 20,
      interSessionGapMin: 15,
      minLeadHours: 12,
      maxLeadDays: 60,
    });
  });

  it('time-off marca o dia inteiro; bloqueio pontual marca o trecho; conflitos vazios por ora', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    // Grade todos os dias 08–18 (a data alvo pode cair em qualquer dia da semana).
    await s.put(
      '/v1/availability/rules',
      {
        rules: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
          weekday: d,
          startMinute: 480,
          endMinute: 1080,
        })),
      },
      jar,
    );

    const future = localDateInDays(7); // dentro de max_lead e após min_lead
    const before = (await (
      await s.get(`/v1/availability/slots?date=${future}&durationMin=50`, jar)
    ).json()) as { slots: SlotView[] };
    expect(before.slots.length).toBeGreaterThan(0);
    expect(before.slots.every((x) => x.available)).toBe(true);

    // Afastamento do dia inteiro.
    const off = await s.post(
      '/v1/availability/time-off',
      { startsOn: future, endsOn: future, reason: 'Congresso' },
      jar,
    );
    expect(off.status).toBe(201);
    const during = (await (
      await s.get(`/v1/availability/slots?date=${future}&durationMin=50`, jar)
    ).json()) as { slots: SlotView[] };
    expect(during.slots.length).toBeGreaterThan(0);
    expect(during.slots.every((x) => x.reason === 'TIME_OFF' && !x.available)).toBe(true);

    // Bloqueio pontual: primeiro slot do dia seguinte.
    const nextDay = localDateInDays(8);
    const daySlots = (await (
      await s.get(`/v1/availability/slots?date=${nextDay}&durationMin=50`, jar)
    ).json()) as { slots: SlotView[]; timeZone: string };
    const first = daySlots.slots[0]!;
    const blockRes = await s.post(
      '/v1/availability/blocks',
      {
        startsAt: first.start,
        endsAt: new Date(new Date(first.start).getTime() + 3_600_000).toISOString(),
        reason: 'Supervisão',
      },
      jar,
    );
    expect(blockRes.status).toBe(201);
    const body = (await blockRes.json()) as { conflicts: unknown[] };
    expect(body.conflicts).toEqual([]); // sem scheduling ainda (F3.3 conecta)

    const afterBlock = (await (
      await s.get(`/v1/availability/slots?date=${nextDay}&durationMin=50`, jar)
    ).json()) as { slots: SlotView[] };
    // Bloqueio 08:00–09:00: candidatas 08:00 e 08:30 tocam (50 min + gap 15);
    // 09:00 começa exatamente no fim do bloqueio → livre.
    expect(afterBlock.slots[0]!.reason).toBe('BLOCKED');
    expect(afterBlock.slots[1]!.reason).toBe('BLOCKED');
    expect(afterBlock.slots[2]!.reason).toBe('FREE');
  });

  it('grade: paciente lê a grade do SEU tenant; paciente sem cadastro → 404 neutro', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const patientJar = await patientInTenant(s, jar);
    await s.put(
      '/v1/availability/rules',
      {
        rules: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
          weekday: d,
          startMinute: 480,
          endMinute: 1080,
        })),
      },
      jar,
    );

    const future = localDateInDays(7);
    const asPatient = await s.get(
      `/v1/availability/slots?date=${future}&durationMin=50`,
      patientJar,
    );
    expect(asPatient.status).toBe(200);
    const grade = (await asPatient.json()) as { timeZone: string; slots: SlotView[] };
    expect(grade.timeZone).toBe('America/Sao_Paulo');
    expect(grade.slots.length).toBeGreaterThan(0);

    // Paciente SEM cadastro: 404 com código estável.
    await s.post('/v1/auth/register', {
      name: 'Sem Cadastro',
      email: 'sem.cadastro@exemplo.com',
      password: SENHA_NOVA,
    });
    const orphanJar = new CookieJar();
    await s.post(
      '/v1/auth/login',
      { email: 'sem.cadastro@exemplo.com', password: SENHA_NOVA },
      orphanJar,
    );
    const orphan = await s.get(`/v1/availability/slots?date=${future}&durationMin=50`, orphanJar);
    expect(orphan.status).toBe(404);
    const problem = (await orphan.json()) as { code?: string };
    expect(problem.code).toBe('PATIENT_PROFILE_NOT_FOUND');
  });

  it('guarda de papel: paciente não configura disponibilidade (403); sem login 401', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const patientJar = await patientInTenant(s, jar);

    const forbidden = await s.put(
      '/v1/availability/rules',
      { rules: [{ weekday: 1, startMinute: 480, endMinute: 720 }] },
      patientJar,
    );
    expect(forbidden.status).toBe(403);

    const anon = await s.get('/v1/availability/rules');
    expect(anon.status).toBe(401);
  });

  it('eventos AvailabilityChanged/TimeOffCreated/BlockCreated vão ao outbox na mesma transação', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    await s.put(
      '/v1/availability/rules',
      {
        rules: [0, 1, 2, 3, 4, 5, 6].map((d) => ({
          weekday: d,
          startMinute: 480,
          endMinute: 1080,
        })),
      },
      jar,
    );
    const future = localDateInDays(9);
    await s.post(
      '/v1/availability/time-off',
      { startsOn: future, endsOn: future, reason: 'Reunião clínica' },
      jar,
    );
    const slots = (await (
      await s.get(`/v1/availability/slots?date=${localDateInDays(10)}&durationMin=50`, jar)
    ).json()) as { slots: SlotView[] };
    await s.post(
      '/v1/availability/blocks',
      {
        startsAt: slots.slots[0]!.start,
        endsAt: new Date(new Date(slots.slots[0]!.start).getTime() + 1_800_000).toISOString(),
        reason: 'Pausa',
      },
      jar,
    );

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT type FROM platform.outbox
        WHERE type IN ('AvailabilityChanged.v1','AvailabilitySettingsChanged.v1','TimeOffCreated.v1','BlockCreated.v1')
        ORDER BY type`,
    );
    const types = events.rows.map((r) => r.type as string);
    expect(types).toContain('AvailabilityChanged.v1');
    expect(types).toContain('TimeOffCreated.v1');
    expect(types).toContain('BlockCreated.v1');
  });
});
