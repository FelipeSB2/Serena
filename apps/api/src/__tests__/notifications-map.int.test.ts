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
import { PURCHASES_TOKENS } from '../modules/purchases/public-api';
import type { WarnNearExpiryPurchases } from '../modules/purchases/public-api';

/**
 * F5.2 — mapa completo da spec §10 (M11): cada notificação da tabela do plano
 * (evento → destinatário → template) é exercida ponta a ponta com app real,
 * PG real e canal em memória. Este arquivo é a PROVA do "pronto quando" do M11:
 * "cada notificação da spec §10 tem template, teste e é entregue".
 *
 * Linhas já cobertas por specs anteriores (F2.4/F3.4/F5.1) não se repetem aqui:
 * confirmação/lembrete/cancelamento/remarcação/aguardando ao PACIENTE,
 * instruções/pagamento confirmado/expiração ao PACIENTE.
 */
const kit = createKit();
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-mapa@serena.local';
const EMAIL_PAC = 'maria.mapa@exemplo.com';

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
    warnNearExpiry: app.get<WarnNearExpiryPurchases>(PURCHASES_TOKENS.WARN_NEAR_EXPIRY),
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
    displayName: 'Dra. Mapa',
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
  await s.req('POST', '/v1/patients', { fullName: 'Maria Mapa', email: EMAIL_PAC }, proJar);
  await s.req('POST', '/v1/auth/register', {
    name: 'Maria Mapa',
    email: EMAIL_PAC,
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.req('POST', '/v1/auth/login', { email: EMAIL_PAC, password: SENHA_NOVA }, jar);
  await s.req('POST', '/v1/patients', { fullName: 'Maria Mapa' }, jar);
  return jar;
}

/** Compra Essencial (4 sessões) + confirmação do pagamento → créditos no saldo. */
async function buyAndConfirm(
  s: Awaited<ReturnType<typeof start>>,
  patientJar: CookieJar,
  proJar: CookieJar,
) {
  const list = (await (await s.req('GET', '/v1/packages', undefined, patientJar)).json()) as {
    items: Array<{ id: string; name: string; version: number }>;
  };
  const t = list.items.find((i) => i.name === 'Essencial')!;
  const res = await s.req(
    'POST',
    '/v1/patients/me/purchases',
    { templateId: t.id, acceptedTemplateVersion: t.version },
    patientJar,
  );
  expect(res.status).toBe(201);
  const body = (await res.json()) as { purchase: { id: string }; payment: { id: string } };
  const confirm = await s.req('POST', `/v1/payments/${body.payment.id}/confirm`, undefined, proJar);
  expect(confirm.status).toBe(200);
  // Ativação e concessão de créditos são orientadas a eventos — entregue o outbox.
  await flush(s);
  return body;
}

/** Grade aberta + marca uma sessão `daysAhead` à frente (retorna id + horário). */
async function bookAhead(
  s: Awaited<ReturnType<typeof start>>,
  proJar: CookieJar,
  patientJar: CookieJar,
  idem: string,
  daysAhead = 3,
) {
  const rules = Array.from({ length: 7 }, (_, wd) => ({
    weekday: wd,
    startMinute: 480,
    endMinute: 1080,
  }));
  await s.req('PUT', '/v1/availability/rules', { rules }, proJar);
  const date = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(apiClock.now().getTime() + daysAhead * 86_400_000));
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
    slots,
  };
}

async function flush(s: Awaited<ReturnType<typeof start>>) {
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
}

function proEmails(subject: string): OutgoingEmail[] {
  return channel.sent.filter((m) => m.to === EMAIL_PRO && m.subject === subject);
}

function pacEmails(subject: string): OutgoingEmail[] {
  return channel.sent.filter((m) => m.to === EMAIL_PAC && m.subject === subject);
}

describe('NOTIFICATIONS F5.2 — mapa da spec §10 (M11)', () => {
  it('PROFISSIONAL: novo agendamento → cancelamento → remarcação do paciente', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    await buyAndConfirm(s, patientJar, proJar);

    const { appointmentId, startsAt, slots } = await bookAhead(
      s,
      proJar,
      patientJar,
      'mapa-spec10-1',
    );
    await flush(s);

    // Novo agendamento.
    const booked = proEmails('Serena — novo agendamento');
    expect(booked).toHaveLength(1);
    expect(booked[0]!.text).toContain('Maria Mapa');
    expect(booked[0]!.text).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(booked[0]!.text).toContain('não contém nenhum dado clínico');

    // Remarcação pelo paciente.
    const nextFree = slots.slots.find((x) => x.available && x.start !== startsAt)!;
    const iso = new Date(nextFree.start).toISOString().replace(/\.\d{3}Z$/, '+00:00');
    await s.req(
      'POST',
      `/v1/appointments/${appointmentId}/reschedule`,
      { startsAt: iso },
      patientJar,
    );
    await flush(s);
    const resched = proEmails('Serena — sessão remarcada pelo paciente');
    expect(resched).toHaveLength(1);
    expect(resched[0]!.text).toContain('Maria Mapa');

    // Cancelamento pelo paciente (dentro da janela → RETURN).
    await s.req(
      'POST',
      `/v1/appointments/${appointmentId}/cancel`,
      { reason: 'Imprevisto' },
      patientJar,
    );
    await flush(s);
    const cancelled = proEmails('Serena — sessão cancelada pelo paciente');
    expect(cancelled).toHaveLength(1);
    expect(cancelled[0]!.text).toContain('devolvido');
  });

  it('PACIENTE saldo reduzido: sessão realizada e falta registrada', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    await buyAndConfirm(s, patientJar, proJar); // 4 créditos

    const a1 = await bookAhead(s, proJar, patientJar, 'mapa-spec10-2a');
    const a2 = await bookAhead(s, proJar, patientJar, 'mapa-spec10-2b', 4);
    channel.sent.length = 0; // limpa transacionais do setup

    await s.req('POST', `/v1/appointments/${a1.appointmentId}/complete`, undefined, proJar);
    await s.req('POST', `/v1/appointments/${a2.appointmentId}/no-show`, undefined, proJar);
    await flush(s);

    const done = pacEmails('Serena — sessão realizada');
    expect(done).toHaveLength(1);
    expect(done[0]!.text).toContain('utilizado');

    const noShow = pacEmails('Serena — falta registrada em sessão');
    expect(noShow).toHaveLength(1);
    // Política default: noShowOutcome = CONSUME (§18) — aviso diz que usou.
    expect(noShow[0]!.text).toContain('utilizado');
  });

  it('PROFISSIONAL paciente sem créditos: tentativa frustrada avisa (1×/dia)', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    // Sem créditos: book falha 422 NO_CREDITS.
    const rules = Array.from({ length: 7 }, (_, wd) => ({
      weekday: wd,
      startMinute: 480,
      endMinute: 1080,
    }));
    await s.req('PUT', '/v1/availability/rules', { rules }, proJar);
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Sao_Paulo',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date(apiClock.now().getTime() + 3 * 86_400_000));
    const slots = (await (
      await s.req(
        'GET',
        `/v1/availability/slots?date=${date}&durationMin=50`,
        undefined,
        patientJar,
      )
    ).json()) as { slots: Array<{ start: string; available: boolean }> };
    const free = slots.slots.find((x) => x.available)!;

    const book = await s.req(
      'POST',
      '/v1/appointments',
      { startsAt: free.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'mapa-spec10-3' },
    );
    expect(book.status).toBe(422);
    await flush(s);

    const warned = proEmails('Serena — paciente sem créditos');
    expect(warned).toHaveLength(1);
    expect(warned[0]!.text).toContain('Maria Mapa');

    // Segunda tentativa NO MESMO DIA: aviso não duplica (dedupe diário).
    const book2 = await s.req(
      'POST',
      '/v1/appointments',
      { startsAt: free.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'mapa-spec10-3b' },
    );
    expect(book2.status).toBe(422);
    await flush(s);
    expect(proEmails('Serena — paciente sem créditos')).toHaveLength(1);
  });

  it('PROFISSIONAL compras: pacote adquirido (pedido) e pagamento confirmado', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);

    const list = (await (await s.req('GET', '/v1/packages', undefined, patientJar)).json()) as {
      items: Array<{ id: string; name: string; version: number }>;
    };
    const t = list.items.find((i) => i.name === 'Essencial')!;
    const res = await s.req(
      'POST',
      '/v1/patients/me/purchases',
      { templateId: t.id, acceptedTemplateVersion: t.version },
      patientJar,
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as { purchase: { id: string }; payment: { id: string } };
    await flush(s);

    const requested = proEmails('Serena — novo pedido de pacote');
    expect(requested).toHaveLength(1);
    expect(requested[0]!.text).toContain('Maria Mapa');
    expect(requested[0]!.text).toContain('Essencial');
    expect(requested[0]!.text).toContain('R$ 800,00');

    await s.req('POST', `/v1/payments/${body.payment.id}/confirm`, undefined, proJar);
    await flush(s);
    const activated = proEmails('Serena — pagamento confirmado');
    expect(activated).toHaveLength(1);
    expect(activated[0]!.text).toContain('4 sessões');
  });

  it('§9.6 passo 5 — pacote ATIVO perto de vencer: paciente e profissional, idempotente', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const { purchase } = await buyAndConfirm(s, patientJar, proJar);
    channel.sent.length = 0;

    // Validade em 5 dias (dentro da janela de 7) — SQL direto como nos jobs D-13.
    await kit.pool.query(
      `UPDATE purchases.purchases SET expires_at = now() + interval '5 days' WHERE id = $1`,
      [purchase.id],
    );

    const first = await s.warnNearExpiry.execute();
    expect(first.warned).toBe(1);
    await flush(s);

    expect(pacEmails('Serena — seus créditos expiram em breve')).toHaveLength(1);
    const prof = proEmails('Serena — pacote de paciente vence em breve');
    expect(prof).toHaveLength(1);
    expect(prof[0]!.text).toContain('Maria Mapa');

    // Reexecutar o job NÃO duplica (dedupe no enqueue).
    await s.warnNearExpiry.execute();
    await flush(s);
    expect(pacEmails('Serena — seus créditos expiram em breve')).toHaveLength(1);
    expect(proEmails('Serena — pacote de paciente vence em breve')).toHaveLength(1);
  });
});
