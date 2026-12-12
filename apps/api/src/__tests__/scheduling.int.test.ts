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
import { AutoCloseOverdueSessions, SCHEDULING_TOKENS } from '../modules/scheduling/public-api';

/**
 * F3.3 — módulo `scheduling` (M09): agendamento atômico (§9.2) com EXCLUDE,
 * reserva/devolução de crédito na MESMA transação, idempotência, remarcação
 * (§9.3), cancelamento por política (§9.4), remaração exigida, desfechos e
 * correção administrativa (D-08). A corrida de 50 reservas paralelas no mesmo
 * slot (§11) valida a invariante central: exatamente 1 vence.
 */
const kit = createKit();
// Relógio fixo ancorado no agora real (o guard de sessão consulta now() do banco).
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-sched@serena.local';
const EMAIL_PAC = 'maria.sched@exemplo.com';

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

type S = Awaited<ReturnType<typeof start>>;

async function professionalSession(s: S, email = EMAIL_PRO) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email,
    displayName: 'Dra. Sched',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
    actor: { professionalId: string };
  };
  return { jar, professionalId: me.actor.professionalId };
}

async function patientSession(
  s: S,
  email = EMAIL_PAC,
  name = 'Maria Sched',
  existingPro?: { jar: CookieJar; professionalId: string },
) {
  const pro = existingPro ?? (await professionalSession(s));
  await s.post('/v1/patients', { fullName: name, email }, pro.jar);
  await s.post('/v1/auth/register', { name, email, password: SENHA_NOVA });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email, password: SENHA_NOVA }, jar);
  const claim = await s.post('/v1/patients', { fullName: name }, jar);
  expect(claim.status).toBe(201);
  return { ...pro, patientJar: jar };
}

interface Balance {
  patientId: string;
  available: number;
  reserved: number;
  consumed: number;
  expired: number;
}

async function balanceOf(s: S, jar: CookieJar): Promise<Balance> {
  const res = await s.get('/v1/credits/me', jar);
  expect(res.status).toBe(200);
  return ((await res.json()) as { balance: Balance }).balance;
}

/** Grade com duas janelas por dia (08–12 e 14–18, fuso SP) em TODOS os dias. */
async function putGridRules(s: S, jar: CookieJar) {
  const rules: Array<{ weekday: number; startMinute: number; endMinute: number }> = [];
  for (let wd = 0; wd <= 6; wd++) {
    rules.push({ weekday: wd, startMinute: 480, endMinute: 720 });
    rules.push({ weekday: wd, startMinute: 840, endMinute: 1080 });
  }
  const res = await s.put('/v1/availability/rules', { rules }, jar);
  expect(res.status).toBe(200);
}

async function grantCredits(s: S, pro: CookieJar, patientId: string, quantity: number) {
  const res = await s.post(
    '/v1/credits/manual-adjust',
    { patientId, quantity, reason: 'Teste F3.3' },
    pro,
  );
  expect(res.status).toBe(201);
}

/** Data local (SP) daqui a N dias no formato YYYY-MM-DD. */
function localDateInDays(days: number): string {
  const t = new Date(apiClock.now().getTime() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(t);
}

/** Meio-dia local (SP) daqui a N dias como instante na hora UTC dada. */
function localNoonUtc(daysAhead: number, hourUtc: number): Date {
  const [y, m, d] = localDateInDays(daysAhead).split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!, hourUtc, 0));
}

/** Primeiro slot LIVRE da grade do dia com a duração dada. */
async function firstFreeSlot(
  s: S,
  jar: CookieJar,
  daysAhead: number,
  durationMin = 50,
): Promise<{ start: string; time: string }> {
  const date = localDateInDays(daysAhead);
  const res = await s.get(`/v1/availability/slots?date=${date}&durationMin=${durationMin}`, jar);
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    slots: Array<{ time: string; start: string; available: boolean }>;
  };
  const free = body.slots.find((x) => x.available);
  if (!free) throw new Error(`sem slot livre em ${date}`);
  return { start: free.start, time: free.time };
}

function key(n: number): string {
  return `test-key-${n}-${Math.random().toString(36).slice(2, 10)}`;
}

async function book(
  s: S,
  jar: CookieJar,
  body: Record<string, unknown>,
  idemKey?: string,
): Promise<Response> {
  return s.post(
    '/v1/appointments',
    body,
    jar,
    idemKey ? { 'idempotency-key': idemKey } : undefined,
  );
}

describe('SCHEDULING F3.3 — agendamento atômico (M09)', () => {
  it('POST idempotente: reserva crédito, replay devolve o MESMO id, sem chave é 400', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 2);
    const slot = await firstFreeSlot(s, patientJar, 3);

    const noKey = await book(s, patientJar, { startsAt: slot.start, durationMin: 50 });
    expect(noKey.status).toBe(400);
    expect(((await noKey.json()) as { code: string }).code).toBe('IDEMPOTENCY_KEY_REQUIRED');

    const k = key(1);
    const first = await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, k);
    expect(first.status).toBe(201);
    const created = (
      (await first.json()) as {
        appointment: { appointmentId: string; status: string; origin: string };
        replayed: boolean;
      }
    ).appointment;
    expect(created.status).toBe('SCHEDULED');
    expect(created.origin).toBe('PATIENT');

    const replay = await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, k);
    expect(replay.status).toBe(201);
    const replayBody = (await replay.json()) as {
      appointment: { appointmentId: string };
      replayed: boolean;
    };
    expect(replayBody.replayed).toBe(true);
    expect(replayBody.appointment.appointmentId).toBe(created.appointmentId);

    // Chave reusada com corpo DIFERENTE → 409 IDEMPOTENCY_KEY_REUSED.
    const outroSlot = await firstFreeSlot(s, patientJar, 4);
    const reused = await book(s, patientJar, { startsAt: outroSlot.start, durationMin: 50 }, k);
    expect(reused.status).toBe(409);
    expect(((await reused.json()) as { code: string }).code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Reserva exata: available -1 / reserved +1 (replay não duplica).
    const bal1 = await balanceOf(s, patientJar);
    expect(bal1.available).toBe(bal0.available + 1); // +2 concedidos -1 reservado
    expect(bal1.reserved).toBe(bal0.reserved + 1);
  });

  it('mesmo slot de novo → 409 SLOT_TAKEN e o rollback devolve o crédito', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 2);
    const slot = await firstFreeSlot(s, patientJar, 3);

    const first = await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(2));
    expect(first.status).toBe(201);

    const conflict = await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(3));
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { code: string }).code).toBe('SLOT_TAKEN');

    // §9.2 passo 3: rollback total — o crédito da tentativa fracassada voltou.
    const bal1 = await balanceOf(s, patientJar);
    expect(bal1.available).toBe(bal0.available + 1);
    expect(bal1.reserved).toBe(bal0.reserved + 1);
    expect(bal1.consumed).toBe(bal0.consumed);
  });

  it('CORRIDA: 50 reservas paralelas no mesmo slot → exatamente 1 vence (§11)', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 50);
    const slot = await firstFreeSlot(s, patientJar, 3);

    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, `race-${i}-${key(4)}`),
      ),
    );
    const statuses = results.map((r) => r.status);
    const winners = statuses.filter((x) => x === 201);
    const taken = statuses.filter((x) => x === 409);
    expect(winners).toHaveLength(1);
    expect(taken).toHaveLength(49);

    // Conservação após a corrida: 50 concedidos, 1 reservado, 49 voltaram.
    const bal1 = await balanceOf(s, patientJar);
    expect(bal1.available).toBe(bal0.available + 49);
    expect(bal1.reserved).toBe(bal0.reserved + 1);

    // E a agenda tem EXATAMENTE 1 agendamento naquele horário.
    const from = new Date(apiClock.now().getTime() - 86_400_000).toISOString();
    const to = new Date(apiClock.now().getTime() + 7 * 86_400_000).toISOString();
    const agenda = await s.get(`/v1/agenda?from=${from}&to=${to}`, jar);
    expect(agenda.status).toBe(200);
    const items = ((await agenda.json()) as { items: Array<{ startsAt: string }> }).items;
    expect(items.filter((i) => i.startsAt === slot.start)).toHaveLength(1);
  });

  it('remarcação §9.3: crédito intocado; horário ocupado mantém o original', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 3);
    const slotA = await firstFreeSlot(s, patientJar, 3);
    const bookA = await book(s, patientJar, { startsAt: slotA.start, durationMin: 50 }, key(5));
    const aptA = ((await bookA.json()) as { appointment: { appointmentId: string } }).appointment;

    // Segundo slot distinto (2 h depois do primeiro, ainda na janela da tarde/manhã).
    const slotB = {
      start: new Date(new Date(slotA.start).getTime() + 2 * 3_600_000).toISOString(),
    };

    const resch = await s.post(
      `/v1/appointments/${aptA.appointmentId}/reschedule`,
      { startsAt: slotB.start },
      patientJar,
    );
    expect(resch.status).toBe(200);
    const moved = (await resch.json()) as { status: string; startsAt: string };
    expect(moved.status).toBe('SCHEDULED');
    expect(moved.startsAt).toBe(slotB.start);

    // Crédito NÃO se move na remarcação (segue reservado).
    const bal1 = await balanceOf(s, patientJar);
    expect(bal1.reserved).toBe(bal0.reserved + 1);
    expect(bal1.available).toBe(bal0.available + 2);

    // Detalhe com histórico BOOKED + RESCHEDULED.
    const detail = await s.get(`/v1/appointments/${aptA.appointmentId}`, patientJar);
    const detailBody = (await detail.json()) as {
      history: Array<{ transition: string }>;
    };
    expect(detailBody.history.map((h) => h.transition)).toEqual(
      expect.arrayContaining(['BOOKED', 'RESCHEDULED']),
    );

    // Agora ocupa o slot B com OUTRO agendamento e tenta remarcar A para lá.
    const bookB = await book(s, patientJar, { startsAt: slotB.start, durationMin: 50 }, key(6));
    expect(bookB.status).toBe(409); // B está ocupado pelo próprio A remarcado
    const slotC = await firstFreeSlot(s, patientJar, 4);
    const bookC = await book(s, patientJar, { startsAt: slotC.start, durationMin: 50 }, key(7));
    expect(bookC.status).toBe(201);
    const conflictResch = await s.post(
      `/v1/appointments/${aptA.appointmentId}/reschedule`,
      { startsAt: slotC.start },
      patientJar,
    );
    expect(conflictResch.status).toBe(409);
    expect(((await conflictResch.json()) as { code: string }).code).toBe('SLOT_TAKEN');

    // §9.3.3: o original permanece INTACTO (horário B preservado).
    const after = await s.get(`/v1/appointments/${aptA.appointmentId}`, patientJar);
    const afterBody = (await after.json()) as { appointment: { startsAt: string } };
    expect(afterBody.appointment.startsAt).toBe(slotB.start);
  });

  it('cancelamento §9.4: livre devolve, tardio consome, profissional sempre devolve', async () => {
    const s = await start();
    const { jar, patientJar, professionalId } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 5);

    // (a) Livre: D+3, paciente cancela → RETURN (FREE_WINDOW).
    const slotLivre = await firstFreeSlot(s, patientJar, 3);
    const aptLivre = (
      (await (
        await book(s, patientJar, { startsAt: slotLivre.start, durationMin: 50 }, key(8))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    const preview = await s.get(
      `/v1/appointments/${aptLivre.appointmentId}/cancellation-preview`,
      patientJar,
    );
    const previewBody = (await preview.json()) as {
      creditOutcome: string;
      reasonCode: string;
      policyVersion: number;
    };
    expect(previewBody.creditOutcome).toBe('RETURN');
    expect(previewBody.reasonCode).toBe('FREE_WINDOW');

    const cancelLivre = await s.post(
      `/v1/appointments/${aptLivre.appointmentId}/cancel`,
      { reason: 'Imprevisto' },
      patientJar,
    );
    expect(cancelLivre.status).toBe(200);
    expect(((await cancelLivre.json()) as { status: string }).status).toBe('CANCELLED');
    let bal = await balanceOf(s, patientJar);
    // 5 concedidos − 1 reservado + 1 devolvido = A0+5; reservado volta a 0.
    expect(bal.available).toBe(bal0.available + 5);
    expect(bal.reserved).toBe(bal0.reserved);

    // (b) Tardio: profissional agenda em 2 h COM override (D-05); paciente
    // cancela < 24 h → LATE_BY_PATIENT → CONSUME (default da política).
    const tarde = new Date(apiClock.now().getTime() + 2 * 3_600_000).toISOString();
    const aptTardio = (
      (await (
        await book(
          s,
          jar,
          {
            startsAt: tarde,
            durationMin: 50,
            patientId: bal0.patientId,
            overrideReason: 'Encaixe de última hora',
          },
          key(9),
        )
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    const previewTardio = await s.get(
      `/v1/appointments/${aptTardio.appointmentId}/cancellation-preview`,
      patientJar,
    );
    const pb = (await previewTardio.json()) as { creditOutcome: string; reasonCode: string };
    expect(pb.creditOutcome).toBe('CONSUME');
    expect(pb.reasonCode).toBe('LATE_BY_PATIENT');

    const cancelTardio = await s.post(
      `/v1/appointments/${aptTardio.appointmentId}/cancel`,
      {},
      patientJar,
    );
    expect(cancelTardio.status).toBe(200);
    bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed + 1);
    expect(bal.reserved).toBe(bal0.reserved);

    // (c) Profissional cancela (também em cima da hora) → RETURN sempre.
    const aptPro = (
      (await (
        await book(
          s,
          jar,
          {
            startsAt: new Date(apiClock.now().getTime() + 3 * 3_600_000).toISOString(),
            durationMin: 50,
            patientId: bal0.patientId,
            overrideReason: 'Encaixe',
          },
          key(10),
        )
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    const cancelPro = await s.post(
      `/v1/appointments/${aptPro.appointmentId}/cancel`,
      { reason: 'Conflito da clínica' },
      jar,
    );
    expect(cancelPro.status).toBe(200);
    bal = await balanceOf(s, patientJar);
    expect(bal.available).toBe(bal0.available + 4);
    expect(bal.reserved).toBe(bal0.reserved);
    void professionalId;
  });

  it('awaiting-reschedule: devolve, rebook reserva de novo, complete consome (§9.5)', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 2);
    const slot = await firstFreeSlot(s, patientJar, 3);
    const apt = (
      (await (
        await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(11))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;

    const balBook = await balanceOf(s, patientJar);
    expect(balBook.reserved).toBe(bal0.reserved + 1);

    const awaiting = await s.post(
      `/v1/appointments/${apt.appointmentId}/awaiting-reschedule`,
      { reason: 'Profissional adoeceu' },
      jar,
    );
    expect(awaiting.status).toBe(200);
    expect(((await awaiting.json()) as { status: string }).status).toBe('AWAITING_RESCHEDULE');

    // Crédito devolvido na entrada do AWAITING.
    let bal = await balanceOf(s, patientJar);
    expect(bal.available).toBe(balBook.available + 1);
    expect(bal.reserved).toBe(balBook.reserved - 1);

    // Rebook: novo horário reserva NOVAMENTE (pode ser outro lote).
    const novo = new Date(new Date(slot.start).getTime() + 86_400_000).toISOString();
    const rebook = await s.post(
      `/v1/appointments/${apt.appointmentId}/reschedule`,
      { startsAt: novo },
      jar,
    );
    expect(rebook.status).toBe(200);
    expect(((await rebook.json()) as { status: string }).status).toBe('SCHEDULED');
    bal = await balanceOf(s, patientJar);
    expect(bal.reserved).toBe(bal0.reserved + 1);

    const done = await s.post(`/v1/appointments/${apt.appointmentId}/complete`, {}, jar);
    expect(done.status).toBe(200);
    expect(((await done.json()) as { status: string }).status).toBe('COMPLETED');

    // Conservação final: consumed +1, reserved volta ao baseline.
    bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed + 1);
    expect(bal.reserved).toBe(bal0.reserved);
  });

  it('no-show pela profissional consome; sessão realizada consome (política default)', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 3);
    const slot = await firstFreeSlot(s, patientJar, 3);

    const apt1 = (
      (await (
        await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(12))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    const falta = await s.post(`/v1/appointments/${apt1.appointmentId}/no-show`, {}, jar);
    expect(falta.status).toBe(200);
    expect(((await falta.json()) as { status: string }).status).toBe('NO_SHOW');
    let bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed + 1);

    // Paciente NÃO registra falta (NO_SHOW_SELF_FORBIDDEN no preview da política).
    const slot2 = await firstFreeSlot(s, patientJar, 4);
    const apt2 = (
      (await (
        await book(s, patientJar, { startsAt: slot2.start, durationMin: 50 }, key(13))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    const autoFalta = await s.post(
      `/v1/appointments/${apt2.appointmentId}/no-show`,
      {},
      patientJar,
    );
    expect([403, 404]).toContain(autoFalta.status);

    const done = await s.post(`/v1/appointments/${apt2.appointmentId}/complete`, {}, jar);
    expect(done.status).toBe(200);
    bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed + 2);
    expect(bal.reserved).toBe(bal0.reserved);
  });

  it('correção D-08: motivo obrigatório e compensação no ledger (nunca edição)', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 2);
    const slot = await firstFreeSlot(s, patientJar, 3);
    const apt = (
      (await (
        await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(14))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;
    await s.post(`/v1/appointments/${apt.appointmentId}/complete`, {}, jar);

    // Correção sem motivo válido → zod recusa (400 INVALID_BODY).
    const noReason = await s.post(
      `/v1/appointments/${apt.appointmentId}/correct`,
      { toStatus: 'CANCELLED', reason: 'x' },
      jar,
    );
    expect(noReason.status).toBe(400);

    // COMPLETED → CANCELLED: devolve por compensação (consumed -1, available +1).
    const correct = await s.post(
      `/v1/appointments/${apt.appointmentId}/correct`,
      { toStatus: 'CANCELLED', reason: 'Sessão não ocorreu — erro de registro' },
      jar,
    );
    expect(correct.status).toBe(200);
    expect(((await correct.json()) as { status: string }).status).toBe('CANCELLED');
    let bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed);
    // 2 concedidos − 1 reservado (virou consumed) + 1 compensado = A0+2.
    expect(bal.available).toBe(bal0.available + 2);

    // CANCELLED → NO_SHOW: consome de volta (compensação inversa).
    const reCorrect = await s.post(
      `/v1/appointments/${apt.appointmentId}/correct`,
      { toStatus: 'NO_SHOW', reason: 'Houve falta sim — registro restaurado' },
      jar,
    );
    expect(reCorrect.status).toBe(200);
    bal = await balanceOf(s, patientJar);
    expect(bal.consumed).toBe(bal0.consumed + 1);
    expect(bal.available).toBe(bal0.available + 1);

    // Histórico só ACRESCE: BOOKED, COMPLETED, CORRECTED ×2.
    const detail = await s.get(`/v1/appointments/${apt.appointmentId}`, jar);
    const history = (
      (await detail.json()) as {
        history: Array<{ transition: string; reason: string | null }>;
      }
    ).history;
    expect(history.map((h) => h.transition)).toEqual([
      'BOOKED',
      'COMPLETED',
      'CORRECTED',
      'CORRECTED',
    ]);
    expect(history.filter((h) => h.transition === 'CORRECTED').every((h) => h.reason)).toBe(true);

    // Correção para o estado atual → NO_OP.
    const noOp = await s.post(
      `/v1/appointments/${apt.appointmentId}/correct`,
      { toStatus: 'NO_SHOW', reason: 'Sem mudança real' },
      jar,
    );
    expect(noOp.status).toBe(422);
  });

  it('regras puras §9.2: passado, fora da grade, antecedência e sem crédito', async () => {
    const s = await start();
    const { jar, patientJar, professionalId } = await patientSession(s);
    await putGridRules(s, jar);
    const bal = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal.patientId, 5);

    // Passado.
    const past = new Date(apiClock.now().getTime() - 3_600_000).toISOString();
    const inPast = await book(s, patientJar, { startsAt: past, durationMin: 50 }, key(15));
    expect(inPast.status).toBe(422);
    expect(((await inPast.json()) as { code: string }).code).toBe('SLOT_IN_PAST');

    // Fora da grade (13 h local — almoço entre as janelas 08–12/14–18).
    const lunch = localNoonUtc(3, 16).toISOString(); // 13:00 SP = 16:00 UTC
    const offGrid = await book(s, patientJar, { startsAt: lunch, durationMin: 50 }, key(16));
    expect(offGrid.status).toBe(422);
    expect(((await offGrid.json()) as { code: string }).code).toBe('OUTSIDE_AVAILABILITY');

    // Antecedência mínima (24 h default): amanhã à mesma hora fica < 24 h —
    // usa um horário D+1 dentro da janela da manhã.
    const soon = localNoonUtc(1, 12).toISOString(); // 09:00 SP
    const tooSoon = await book(s, patientJar, { startsAt: soon, durationMin: 50 }, key(17));
    const tooSoonBody = (await tooSoon.json()) as { code: string; status: number };
    if (tooSoon.status === 422) {
      expect(tooSoonBody.code).toBe('OUTSIDE_LEAD_WINDOW');
    } else {
      // Se por acaso já são > 24 h (fuso), o booking é válido — aceita 201.
      expect(tooSoon.status).toBe(201);
    }

    // Sem créditos: outro paciente do MESMO tenant, sem ajuste.
    const semCredito = await patientSession(s, 'joao.semcredito@exemplo.com', 'João Semcrédito', {
      jar,
      professionalId,
    });
    const slotJ = await firstFreeSlot(s, semCredito.patientJar, 3);
    const noCredits = await book(
      s,
      semCredito.patientJar,
      { startsAt: slotJ.start, durationMin: 50 },
      key(18),
    );
    expect(noCredits.status).toBe(422);
    expect(((await noCredits.json()) as { code: string }).code).toBe('NO_CREDITS');

    // D-05: profissional com override marca FORA da grade — mas NUNCA em
    // conflito com outro agendamento nem sem crédito.
    const overlap = await book(
      s,
      jar,
      {
        startsAt: lunch,
        durationMin: 50,
        patientId: bal.patientId,
        overrideReason: 'Caso urgente fora da grade',
      },
      key(19),
    );
    expect(overlap.status).toBe(201);
    const conflito = await book(
      s,
      jar,
      {
        startsAt: lunch,
        durationMin: 50,
        patientId: bal.patientId,
        overrideReason: 'Tentativa de conflito',
      },
      key(20),
    );
    expect(conflito.status).toBe(409);
    expect(((await conflito.json()) as { code: string }).code).toBe('SLOT_TAKEN');
  });

  it('leitura: agenda da profissional, /me do paciente e isolamento entre papéis', async () => {
    const s = await start();
    const pro1 = await patientSession(s);
    const { jar, patientJar, professionalId } = pro1;
    // Segundo paciente do MESMO tenant (ainda 1 profissional ativo — o
    // autocadastro ambíguo com 2+ profissionais é comportamento do patients).
    const segundo = await patientSession(s, 'segundo.paciente@exemplo.com', 'Segundo Paciente', {
      jar,
      professionalId,
    });
    await putGridRules(s, jar);
    const bal = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal.patientId, 1);
    const slot = await firstFreeSlot(s, patientJar, 3);
    const apt = (
      (await (
        await book(s, patientJar, { startsAt: slot.start, durationMin: 50 }, key(21))
      ).json()) as { appointment: { appointmentId: string } }
    ).appointment;

    const from = new Date(apiClock.now().getTime() - 86_400_000).toISOString();
    const to = new Date(apiClock.now().getTime() + 7 * 86_400_000).toISOString();
    const agenda = await s.get(`/v1/agenda?from=${from}&to=${to}`, jar);
    expect(agenda.status).toBe(200);
    const items = ((await agenda.json()) as { items: Array<{ appointmentId: string }> }).items;
    expect(items.some((i) => i.appointmentId === apt.appointmentId)).toBe(true);

    // /me do paciente traz o mesmo agendamento.
    const mine = await s.get('/v1/appointments/me', patientJar);
    expect(mine.status).toBe(200);
    const mineItems = ((await mine.json()) as { items: Array<{ appointmentId: string }> }).items;
    expect(mineItems.some((i) => i.appointmentId === apt.appointmentId)).toBe(true);

    // Isolamento: paciente NÃO acessa a agenda do consultório.
    const patientAgenda = await s.get(`/v1/agenda?from=${from}&to=${to}`, patientJar);
    expect([403, 404]).toContain(patientAgenda.status);

    // Paciente do MESMO tenant não vê agendamento de outro paciente (404).
    const otherPatientDetail = await s.get(
      `/v1/appointments/${apt.appointmentId}`,
      segundo.patientJar,
    );
    expect(otherPatientDetail.status).toBe(404);

    // Profissional de OUTRO tenant também não vê (404 — existência não vaza).
    const outroPro = await professionalSession(s, 'outra.pro@serena.local');
    const crossDetail = await s.get(`/v1/appointments/${apt.appointmentId}`, outroPro.jar);
    expect(crossDetail.status).toBe(404);
  });
});

describe('SCHEDULING F6.1 — fechamento automático (ADR-0006)', () => {
  it('job fecha vencida além da carência, preserva a dentro dela e a reexecução é no-op', async () => {
    const s = await start();
    const { jar, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    const bal0 = await balanceOf(s, patientJar);
    await grantCredits(s, jar, bal0.patientId, 2);

    // Duas sessões: D+2 (vencerá além da carência) e D+4 (continua dentro).
    const slotA = await firstFreeSlot(s, patientJar, 2);
    const bookA = await book(s, patientJar, { startsAt: slotA.start, durationMin: 50 }, key(81));
    expect(bookA.status).toBe(201);
    const aptA = ((await bookA.json()) as { appointment: { appointmentId: string } }).appointment;

    const slotB = await firstFreeSlot(s, patientJar, 4);
    const bookB = await book(s, patientJar, { startsAt: slotB.start, durationMin: 50 }, key(82));
    expect(bookB.status).toBe(201);
    const aptB = ((await bookB.json()) as { appointment: { appointmentId: string } }).appointment;

    const bal1 = await balanceOf(s, patientJar);
    expect(bal1.reserved).toBe(2);

    // Avança 6 dias: fim de A + ~5 dias ⇒ além da carência de 72 h; B ainda dentro.
    apiClock.advance(6 * 86_400_000);

    const autoClose = app!.get<AutoCloseOverdueSessions>(SCHEDULING_TOKENS.AUTO_CLOSE);
    const run1 = await autoClose.execute();
    expect(run1.closed).toBe(1);
    expect(run1.skipped).toBe(0);

    // A: NO_SHOW e crédito consumido; B: intocada.
    const detailA = await s.get(`/v1/appointments/${aptA.appointmentId}`, jar);
    expect(detailA.status).toBe(200);
    expect(((await detailA.json()) as { appointment: { status: string } }).appointment.status).toBe(
      'NO_SHOW',
    );
    const detailB = await s.get(`/v1/appointments/${aptB.appointmentId}`, jar);
    expect(((await detailB.json()) as { appointment: { status: string } }).appointment.status).toBe(
      'SCHEDULED',
    );
    const bal2 = await balanceOf(s, patientJar);
    expect(bal2.consumed).toBe(1);
    expect(bal2.reserved).toBe(1);

    // Histórico com ator do sistema e motivo do fechamento automático.
    const hist = await kit.pool.query(
      `SELECT actor, transition, reason FROM scheduling.appointment_history
        WHERE appointment_id = $1 ORDER BY occurred_at`,
      [aptA.appointmentId],
    );
    const auto = hist.rows.find((r) => r.actor === 'system:auto-close');
    expect(auto?.transition).toBe('NO_SHOW');
    expect(String(auto?.reason)).toContain('Fechamento automático');

    // Trilha de audit: ator system, origem job.
    const aud = await kit.pool.query(
      `SELECT action, actor_kind FROM audit.audit_log WHERE entity_id = $1`,
      [aptA.appointmentId],
    );
    expect(
      aud.rows.some(
        (r) => r.action === 'scheduling.appointment.auto-closed' && r.actor_kind === 'system',
      ),
    ).toBe(true);

    // Evento de desfecho publicado no outbox (alimenta o e-mail do mapa §10).
    await s.dispatcher.dispatchBatch();
    const outbox = await kit.pool.query(
      `SELECT type, payload FROM platform.outbox WHERE type = 'AppointmentNoShow.v1'`,
    );
    expect(
      outbox.rows.some(
        (r) => (r.payload as { appointmentId?: string }).appointmentId === aptA.appointmentId,
      ),
    ).toBe(true);

    // Reexecução: A já fechada, B ainda dentro da carência ⇒ no-op.
    const run2 = await autoClose.execute();
    expect(run2.closed).toBe(0);

    // Válvula (ADR-0006): a profissional corrige o auto-close para COMPLETED.
    const corrected = await s.post(
      `/v1/appointments/${aptA.appointmentId}/correct`,
      { toStatus: 'COMPLETED', reason: 'Sessão ocorrida; auto-close antecipado' },
      jar,
    );
    expect(corrected.status).toBe(200);
    const bal3 = await balanceOf(s, patientJar);
    expect(bal3.consumed).toBe(1); // compensação: CONSUME→COMPLETED é equivalente no ledger
    expect(((await corrected.json()) as { status: string }).status).toBe('COMPLETED');
  });
});
