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
import type { SendDueNotifications } from '../modules/notifications/public-api';

/**
 * F5.1 — lembretes com send_at (M11 timers, D-12): book cria o lembrete PENDENTE
 * com send_at = início − 24 h; o envio respeita a hora; cancelamento e
 * aguardando-remarcação CANCELAM o lembrete; remarcação troca pelo novo horário;
 * preferência desativada mata o lembrete (mas NUNCA as transacionais); endpoints
 * de preferência exigem papel PACIENTE.
 */
const kit = createKit();
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-remind@serena.local';
const EMAIL_PAC = 'maria.remind@exemplo.com';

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
    async req(
      method: string,
      path: string,
      body?: unknown,
      jar?: CookieJar,
      headers?: Record<string, string>,
    ) {
      const res = await fetch(`${base}${path}`, {
        method,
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
  };
}

async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Remind',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.req(
    'POST',
    '/v1/auth/login',
    { email: EMAIL_PRO, password: SENHA_INICIAL },
    jar,
  );
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.req(
    'POST',
    '/v1/auth/password/initial-change',
    { changeToken, newPassword: SENHA_NOVA },
    jar,
  );
  return jar;
}

async function patientSession(s: Awaited<ReturnType<typeof start>>, proJar: CookieJar) {
  await s.req('POST', '/v1/patients', { fullName: 'Maria Remind', email: EMAIL_PAC }, proJar);
  await s.req('POST', '/v1/auth/register', {
    name: 'Maria Remind',
    email: EMAIL_PAC,
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.req('POST', '/v1/auth/login', { email: EMAIL_PAC, password: SENHA_NOVA }, jar);
  await s.req('POST', '/v1/patients', { fullName: 'Maria Remind' }, jar);
  return jar;
}

/** Cenário base: grade aberta + 3 créditos, devolve sessão marcada 3 dias à frente. */
async function bookAhead(
  s: Awaited<ReturnType<typeof start>>,
  proJar: CookieJar,
  patientJar: CookieJar,
  idem: string,
) {
  const rules = Array.from({ length: 7 }, (_, wd) => ({
    weekday: wd,
    startMinute: 480,
    endMinute: 1080,
  }));
  await s.req('PUT', '/v1/availability/rules', { rules }, proJar);
  const me = (await (await s.req('GET', '/v1/credits/me', undefined, patientJar)).json()) as {
    balance: { patientId: string };
  };
  await s.req(
    'POST',
    '/v1/credits/manual-adjust',
    { patientId: me.balance.patientId, quantity: 3, reason: 'Teste lembrete' },
    proJar,
  );
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(apiClock.now().getTime() + 3 * 86_400_000));
  const slots = (await (
    await s.req('GET', `/v1/availability/slots?date=${date}&durationMin=50`, undefined, patientJar)
  ).json()) as { slots: Array<{ start: string; available: boolean }> };
  const free = slots.slots.find((x) => x.available)!;
  const book = await s.req(
    'POST',
    '/v1/appointments',
    { startsAt: free.start, durationMin: 50 },
    patientJar,
    { 'idempotency-key': idem },
  );
  expect(book.status).toBe(201);
  return {
    appointmentId: ((await book.json()) as { appointment: { appointmentId: string } }).appointment
      .appointmentId,
    startsAt: free.start as string,
  };
}

async function flush(s: Awaited<ReturnType<typeof start>>) {
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
}

interface RemRow {
  dedupe_key: string;
  status: string;
  send_at: Date;
}

const reminderRows = async (prefix: string): Promise<RemRow[]> =>
  (
    await kit.pool.query<RemRow>(
      `SELECT dedupe_key, status, send_at FROM notifications.notifications
        WHERE template_key = 'scheduling.appointment-reminder' AND dedupe_key LIKE $1
        ORDER BY dedupe_key`,
      [`${prefix}%`],
    )
  ).rows;

describe('NOTIFICATIONS F5.1 — lembretes com send_at (D-12)', () => {
  it('book cria lembrete PENDING com send_at = início − 24 h; envio só na hora', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const { appointmentId, startsAt } = await bookAhead(s, proJar, patientJar, 'remind-1');

    await flush(s);
    // A confirmação transacional vai imediatamente; o lembrete NÃO.
    expect(channel.sent.filter((m) => m.subject === 'Serena — sessão confirmada')).toHaveLength(1);
    expect(
      channel.sent.filter((m) => m.subject === 'Serena — lembrete da sua sessão'),
    ).toHaveLength(0);

    const rows = await reminderRows(`apt-reminder:${appointmentId}:`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.status).toBe('PENDING');
    expect(new Date(rows[0]!.send_at).getTime()).toBe(
      new Date(startsAt).getTime() - 24 * 3_600_000,
    );

    // 1 ms depois do send_at: o lembrete sai.
    apiClock.set(new Date(new Date(startsAt).getTime() - 24 * 3_600_000 + 1));
    await s.sendDue.execute();
    const sent = channel.sent.filter((m) => m.subject === 'Serena — lembrete da sua sessão');
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain('não contém nenhum dado clínico');
    expect((await reminderRows(`apt-reminder:${appointmentId}:`))[0]!.status).toBe('SENT');
  });

  it('cancelamento CANCELA o lembrete pendente (dedupe por prefixo)', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const { appointmentId, startsAt } = await bookAhead(s, proJar, patientJar, 'remind-2');

    await flush(s);
    expect(await reminderRows(`apt-reminder:${appointmentId}:`)).toHaveLength(1);

    await s.req(
      'POST',
      `/v1/appointments/${appointmentId}/cancel`,
      { reason: 'Imprevisto' },
      patientJar,
    );
    await flush(s);

    const rows = await reminderRows(`apt-reminder:${appointmentId}:`);
    expect(rows[0]!.status).toBe('CANCELLED');
    // Mesmo passado o horário do lembrete, nada é enviado para sessão cancelada.
    apiClock.set(new Date(new Date(startsAt).getTime()));
    await s.sendDue.execute();
    expect(
      channel.sent.filter((m) => m.subject === 'Serena — lembrete da sua sessão'),
    ).toHaveLength(0);
  });

  it('remarcação troca o lembrete: antigo CANCELLED, novo PENDING no novo horário', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const { appointmentId, startsAt } = await bookAhead(s, proJar, patientJar, 'remind-3');
    await flush(s);

    // Novo horário no dia seguinte, 14:00 local (grade 08–18 cobre).
    const newStart = new Date(new Date(startsAt).getTime() + 26 * 3_600_000);
    const iso = newStart.toISOString().replace(/\.\d{3}Z$/, '+00:00');
    await s.req(
      'POST',
      `/v1/appointments/${appointmentId}/reschedule`,
      { startsAt: iso },
      patientJar,
    );
    await flush(s);

    const rows = await reminderRows(`apt-reminder:${appointmentId}:`);
    expect(rows).toHaveLength(2);
    const byKey = new Map(rows.map((r) => [r.dedupe_key, r]));
    const oldKey = `apt-reminder:${appointmentId}:${startsAt}`;
    const newKey = `apt-reminder:${appointmentId}:${new Date(iso).toISOString()}`;
    expect(byKey.get(oldKey)?.status).toBe('CANCELLED');
    expect(byKey.get(newKey)?.status).toBe('PENDING');
    expect(new Date(byKey.get(newKey)!.send_at).getTime()).toBe(
      newStart.getTime() - 24 * 3_600_000,
    );
  });

  it('preferências: GET devolve default true; PATCH desliga lembretes e o próximo book não gera lembrete (transacional segue)', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);

    // Default sem linha.
    const get1 = await s.req('GET', '/v1/notifications/preferences', undefined, patientJar);
    expect(get1.status).toBe(200);
    expect(await get1.json()).toEqual({
      preferences: expect.objectContaining({ remindersEnabled: true }),
    });

    // Desativa lembretes.
    const patch = await s.req(
      'PATCH',
      '/v1/notifications/preferences',
      { remindersEnabled: false },
      patientJar,
    );
    expect(patch.status).toBe(200);
    expect(await patch.json()).toEqual({
      preferences: expect.objectContaining({ remindersEnabled: false }),
    });

    // Book com lembretes desligados: confirmação transacional existe, lembrete NÃO.
    const { appointmentId } = await bookAhead(s, proJar, patientJar, 'remind-4');
    await flush(s);
    expect(channel.sent.filter((m) => m.subject === 'Serena — sessão confirmada')).toHaveLength(1);
    expect(await reminderRows(`apt-reminder:${appointmentId}:`)).toHaveLength(0);

    // Corpo com campo inválido é rejeitado (D-12: só remindersEnabled).
    const bad = await s.req(
      'PATCH',
      '/v1/notifications/preferences',
      { remindersEnabled: 'sim' },
      patientJar,
    );
    expect(bad.status).toBe(400);
  });

  it('endpoint de preferências é do PACIENTE: profissional recebe 403', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const res = await s.req('GET', '/v1/notifications/preferences', undefined, proJar);
    expect(res.status).toBe(403);
  });

  it('agendamento DENTRO da janela de 24 h não gera lembrete', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);

    const rules = Array.from({ length: 7 }, (_, wd) => ({
      weekday: wd,
      startMinute: 480,
      endMinute: 1080,
    }));
    await s.req('PUT', '/v1/availability/rules', { rules }, proJar);
    // Antecedência mínima 0: sessão daqui a 3 h é agendável (estamos DENTRO da
    // janela do lembrete de 24 h — exatamente o cenário deste teste).
    await s.req(
      'PUT',
      '/v1/availability/settings',
      { slotStepMin: 30, interSessionGapMin: 15, minLeadHours: 0, maxLeadDays: 60 },
      proJar,
    );
    const me = (await (await s.req('GET', '/v1/credits/me', undefined, patientJar)).json()) as {
      balance: { patientId: string };
    };
    await s.req(
      'POST',
      '/v1/credits/manual-adjust',
      { patientId: me.balance.patientId, quantity: 1, reason: 'Teste janela' },
      proJar,
    );

    // Sessão daqui a 3 h (dentro da antecedência de 24 h).
    const startsAt = new Date(apiClock.now().getTime() + 3 * 3_600_000);
    const iso = startsAt.toISOString().replace(/\.\d{3}Z$/, '+00:00');
    const book = await s.req(
      'POST',
      '/v1/appointments',
      { startsAt: iso, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'remind-5' },
    );
    expect(book.status).toBe(201);
    const aptId = ((await book.json()) as { appointment: { appointmentId: string } }).appointment
      .appointmentId;

    await flush(s);
    expect(channel.sent.filter((m) => m.subject === 'Serena — sessão confirmada')).toHaveLength(1);
    expect(await reminderRows(`apt-reminder:${aptId}:`)).toHaveLength(0);
  });
});
