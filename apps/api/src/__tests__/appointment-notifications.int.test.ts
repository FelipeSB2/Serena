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
import type { OutgoingEmail, SendDueNotifications } from '../modules/notifications/public-api';

/**
 * F3.4 — notificações do fluxo de agendamento: confirmação no booking,
 * remarcação, cancelamento com desfecho do crédito e aguardando remarcação.
 * Ciclo completo (outbox → handlers → fila → canal em memória); conteúdo
 * neutro (spec §12) e horário no fuso da profissional (D-14).
 */
const kit = createKit();
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-apt-notif@serena.local';

let app: INestApplication | undefined;
let channel: InMemoryEmailChannel;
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
  channel = new InMemoryEmailChannel();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(baseConfig())],
  })
    .overrideProvider(NOTIFICATION_TOKENS.CHANNEL)
    .useValue(channel)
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
    sendDue: app.get<SendDueNotifications>(NOTIFICATION_TOKENS.SEND_DUE),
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

async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Apt Notif',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  return jar;
}

async function patientSession(s: Awaited<ReturnType<typeof start>>, proJar: CookieJar) {
  await s.post('/v1/patients', { fullName: 'Maria Apt', email: 'maria.apt@exemplo.com' }, proJar);
  await s.post('/v1/auth/register', {
    name: 'Maria Apt',
    email: 'maria.apt@exemplo.com',
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email: 'maria.apt@exemplo.com', password: SENHA_NOVA }, jar);
  await s.post('/v1/patients', { fullName: 'Maria Apt' }, jar);
  return jar;
}

/** Entrega o ciclo completo: eventos → handlers → notificações → canal. */
async function flush(s: Awaited<ReturnType<typeof start>>) {
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
}

function bySubject(subject: string): OutgoingEmail[] {
  return channel.sent.filter((m) => m.to === 'maria.apt@exemplo.com' && m.subject === subject);
}

describe('NOTIFICATIONS F3.4 — e-mails do fluxo de agendamento', () => {
  it('booking → confirmação; cancelamento livre → devolução no texto', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);

    // Grade simples todos os dias + créditos.
    const rules = Array.from({ length: 7 }, (_, wd) => ({
      weekday: wd,
      startMinute: 480,
      endMinute: 1080,
    }));
    await s.put('/v1/availability/rules', { rules }, proJar);
    const me = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { patientId: string };
    };
    await s.post(
      '/v1/credits/manual-adjust',
      { patientId: me.balance.patientId, quantity: 2, reason: 'Teste notif' },
      proJar,
    );

    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(apiClock.now().getTime() + 3 * 86_400_000));
    const slots = (await (
      await s.get(`/v1/availability/slots?date=${date}&durationMin=50`, patientJar)
    ).json()) as { slots: Array<{ start: string; available: boolean }> };
    const free = slots.slots.find((x) => x.available)!;

    const book = await s.post(
      '/v1/appointments',
      { startsAt: free.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'notif-apt-1' },
    );
    expect(book.status).toBe(201);
    const aptId = ((await book.json()) as { appointment: { appointmentId: string } }).appointment
      .appointmentId;

    await flush(s);
    const confirmed = bySubject('Serena — sessão confirmada');
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]!.text).toContain('não contém nenhum dado clínico');
    expect(confirmed[0]!.text).toMatch(/\d{2}\/\d{2}\/\d{4}/); // data local formatada

    // Cancelamento dentro da janela → RETURN: texto diz que devolveu.
    await s.post(`/v1/appointments/${aptId}/cancel`, { reason: 'Imprevisto' }, patientJar);
    await flush(s);
    const cancelled = bySubject('Serena — sessão cancelada');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]!.text).toContain('devolvido');
  });

  it('awaiting-reschedule pela profissional → e-mail de remarcação pendente', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const rules = Array.from({ length: 7 }, (_, wd) => ({
      weekday: wd,
      startMinute: 480,
      endMinute: 1080,
    }));
    await s.put('/v1/availability/rules', { rules }, proJar);
    const me = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { patientId: string };
    };
    await s.post(
      '/v1/credits/manual-adjust',
      { patientId: me.balance.patientId, quantity: 1, reason: 'Teste notif' },
      proJar,
    );

    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(apiClock.now().getTime() + 3 * 86_400_000));
    const slots = (await (
      await s.get(`/v1/availability/slots?date=${date}&durationMin=50`, patientJar)
    ).json()) as { slots: Array<{ start: string; available: boolean }> };
    const free = slots.slots.find((x) => x.available)!;

    const book = await s.post(
      '/v1/appointments',
      { startsAt: free.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'notif-apt-2' },
    );
    const aptId = ((await book.json()) as { appointment: { appointmentId: string } }).appointment
      .appointmentId;

    // Fluxo D-07: confirmação + aguardando remarcação (2 e-mails).
    await s.post(
      `/v1/appointments/${aptId}/awaiting-reschedule`,
      { reason: 'Imprevisto da profissional' },
      proJar,
    );
    await flush(s);
    expect(bySubject('Serena — sessão confirmada')).toHaveLength(1);
    const awaiting = bySubject('Serena — sessão aguardando remarcação');
    expect(awaiting).toHaveLength(1);
    expect(awaiting[0]!.text).toContain('devolvido');
    expect(awaiting[0]!.text).toContain('psicóloga');
  });
});
