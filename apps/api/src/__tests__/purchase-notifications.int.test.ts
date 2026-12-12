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
import type { OutgoingEmail } from '../modules/notifications/public-api';
import { PURCHASES_TOKENS } from '../modules/purchases/public-api';
import type { ExpireDuePurchases, WarnDuePurchases } from '../modules/purchases/public-api';
import type { SendDueNotifications } from '../modules/notifications/public-api';

/**
 * F2.4 — notificações do fluxo de compra (plano §2.4): instruções de pagamento ao
 * criar, confirmação CONSOLIDADA (pagamento + créditos) na ativação, aviso prévio
 * de expiração (D-13, uma única vez) e expiração. E-mails reais capturados pelo
 * canal em memória; conteúdo neutro (spec §12).
 */
const kit = createKit();
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-notif@serena.local';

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
    expireDue: app.get<ExpireDuePurchases>(PURCHASES_TOKENS.EXPIRE_DUE),
    warnDue: app.get<WarnDuePurchases>(PURCHASES_TOKENS.WARN_DUE),
    sendDue: app.get<SendDueNotifications>(NOTIFICATION_TOKENS.SEND_DUE),
    async post(path: string, body?: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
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
    displayName: 'Dra. Notif',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  return jar;
}

async function patientSession(s: Awaited<ReturnType<typeof start>>, proJar: CookieJar) {
  await s.post(
    '/v1/patients',
    { fullName: 'Maria Notif', email: 'maria.notif@exemplo.com' },
    proJar,
  );
  await s.post('/v1/auth/register', {
    name: 'Maria Notif',
    email: 'maria.notif@exemplo.com',
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email: 'maria.notif@exemplo.com', password: SENHA_NOVA }, jar);
  await s.post('/v1/patients', { fullName: 'Maria Notif' }, jar);
  return jar;
}

async function buyEssencial(s: Awaited<ReturnType<typeof start>>, patientJar: CookieJar) {
  const list = (await (await s.get('/v1/packages', patientJar)).json()) as {
    items: Array<{ id: string; name: string; version: number }>;
  };
  const t = list.items.find((i) => i.name === 'Essencial')!;
  const res = await s.post(
    '/v1/patients/me/purchases',
    { templateId: t.id, acceptedTemplateVersion: t.version },
    patientJar,
  );
  expect(res.status).toBe(201);
  return (await res.json()) as { purchase: { id: string }; payment: { id: string } };
}

/** Entrega o ciclo completo: eventos → handlers → notificações → canal. */
async function flush(s: Awaited<ReturnType<typeof start>>) {
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
}

function bySubject(email: string, subject: string): OutgoingEmail[] {
  return channel.sent.filter((m) => m.to === email && m.subject === subject);
}

describe('NOTIFICATIONS F2.4 — e-mails do fluxo de compra', () => {
  it('compra dispara instruções de pagamento; confirmação dispara e-mail CONSOLIDADO', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const body = await buyEssencial(s, patientJar);

    await flush(s);
    const instructions = bySubject('maria.notif@exemplo.com', 'Serena — como pagar seu pacote');
    expect(instructions).toHaveLength(1);
    expect(instructions[0]!.text).toContain('Essencial');
    expect(instructions[0]!.text).toContain('R$ 800,00');
    expect(instructions[0]!.text).toContain('não contém nenhum dado clínico');

    // Confirmação → ativação → e-mail consolidado (pagamento + créditos + validade).
    await s.post(`/v1/payments/${body.payment.id}/confirm`, undefined, proJar);
    await flush(s);

    const confirmed = bySubject('maria.notif@exemplo.com', 'Serena — pagamento confirmado');
    expect(confirmed).toHaveLength(1);
    expect(confirmed[0]!.text).toContain('4 sessões');
    expect(confirmed[0]!.text).toContain('Essencial');
  });

  it('aviso prévio D-13: UMA vez por compra (job idempotente); expiração avisa depois', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const patientJar = await patientSession(s, proJar);
    const body = await buyEssencial(s, patientJar);
    await flush(s); // instruções

    // Backdate: falta ~1 dia para o prazo (7 dias, aviso com 2 de antecedência).
    await kit.pool.query(
      `UPDATE purchases.purchases SET created_at = now() - interval '6 days' WHERE id = $1`,
      [body.purchase.id],
    );

    const first = await s.warnDue.execute();
    expect(first.warned).toBe(1);
    const second = await s.warnDue.execute(); // idempotente
    expect(second.warned).toBe(0);

    await flush(s);
    const warning = bySubject('maria.notif@exemplo.com', 'Serena — seu pedido expira em breve');
    expect(warning).toHaveLength(1);
    expect(warning[0]!.text).toContain('Essencial');

    // Expira de fato (8 dias) → e-mail de expiração.
    await kit.pool.query(
      `UPDATE purchases.purchases SET created_at = now() - interval '8 days' WHERE id = $1`,
      [body.purchase.id],
    );
    await s.expireDue.execute();
    await flush(s);
    const expired = bySubject('maria.notif@exemplo.com', 'Serena — pedido expirado');
    expect(expired).toHaveLength(1);
  });
});
