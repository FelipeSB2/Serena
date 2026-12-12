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
import { PAYMENTS_TOKENS } from '../modules/payments/public-api';
import type { CreatePayment } from '../modules/payments/public-api';

/**
 * F2.1 — módulo `payments` (M06): ciclo de vida do pagamento com provider MANUAL.
 * Cobertura do plano §5: UPDATE condicional (dupla confirmação concorrente =
 * exatamente 1 evento), idempotência de cada transição, anti-IDOR por tenant e
 * invariantes do CREATE (valor congelado, paciente ativo, cobrança única por compra).
 * A criação NÃO é HTTP — nasce na transação do RequestPurchase (F2.3); aqui a
 * invocamos pelo use case (DI), como o purchases fará.
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-pag@serena.local';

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
    createPayment: app.get<CreatePayment>(PAYMENTS_TOKENS.CREATE),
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

async function professionalSession(s: Awaited<ReturnType<typeof start>>, email = EMAIL_PRO) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email,
    displayName: 'Dra. Pag',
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

async function createPatientInTenant(
  s: Awaited<ReturnType<typeof start>>,
  jar: CookieJar,
  fullName: string,
  email: string,
) {
  const res = await s.post('/v1/patients', { fullName, email }, jar);
  expect(res.status).toBe(201);
  return ((await res.json()) as { patientId: string }).patientId;
}

/** Cria pagamento PENDING via use case (caminho do purchases, F2.3). */
async function charge(
  s: Awaited<ReturnType<typeof start>>,
  professionalId: string,
  patientId: string,
  amountCents = 80000,
) {
  const { paymentId } = await s.createPayment.execute({
    professionalId,
    patientId,
    reference: { type: 'purchase', id: kit.ids.next() },
    amountCents,
  });
  return paymentId;
}

describe('PAYMENTS F2.1 — ciclo de vida MANUAL (M06, §9.1)', () => {
  it('cria PENDING com valor congelado + evento created; lista com filtros', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const referenceId = kit.ids.next();
    const { paymentId } = await s.createPayment.execute({
      professionalId,
      patientId,
      reference: { type: 'purchase', id: referenceId },
      amountCents: 12345,
    });

    const get = (await (await s.get(`/v1/payments/${paymentId}`, jar)).json()) as {
      payment: { status: string; amountCents: number; method: string; kind: string };
    };
    expect(get.payment.status).toBe('PENDING');
    expect(get.payment.amountCents).toBe(12345);
    expect(get.payment.method).toBe('MANUAL');
    expect(get.payment.kind).toBe('CHARGE');

    const list = (await (await s.get('/v1/payments', jar)).json()) as {
      items: Array<{ id: string; status: string }>;
    };
    expect(list.items).toHaveLength(1);
    const filtered = (await (await s.get('/v1/payments?status=CONFIRMED', jar)).json()) as {
      items: unknown[];
    };
    expect(filtered.items).toHaveLength(0);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ payload: { paymentId: string; change: string } }>(
      `SELECT payload FROM platform.outbox WHERE type = 'PaymentChanged.v1' AND payload->>'paymentId' = $1`,
      [paymentId],
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]!.payload.change).toBe('created');
  });

  it('confirma; 2ª confirmação é no-op (changed=false) sem novo evento', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const paymentId = await charge(s, professionalId, patientId);

    const first = (await (
      await s.post(`/v1/payments/${paymentId}/confirm`, undefined, jar)
    ).json()) as {
      changed: boolean;
      payment: { status: string; confirmedAt: string | null };
    };
    expect(first.changed).toBe(true);
    expect(first.payment.status).toBe('CONFIRMED');
    expect(first.payment.confirmedAt).toBeTruthy();

    const second = (await (
      await s.post(`/v1/payments/${paymentId}/confirm`, undefined, jar)
    ).json()) as {
      changed: boolean;
      payment: { status: string };
    };
    expect(second.changed).toBe(false);
    expect(second.payment.status).toBe('CONFIRMED');

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'PaymentChanged.v1' AND payload->>'paymentId' = $1 AND payload->>'change' = 'confirmed'`,
      [paymentId],
    );
    expect(events.rows).toHaveLength(1); // exatamente 1 concessão → 1 evento
  });

  it('N confirmações concorrentes → exatamente 1 changed=true e 1 evento (race real)', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const paymentId = await charge(s, professionalId, patientId);

    const results = await Promise.all(
      Array.from({ length: 8 }, () =>
        s
          .post(`/v1/payments/${paymentId}/confirm`, undefined, jar)
          .then((r) => r.json() as Promise<{ changed: boolean }>),
      ),
    );
    expect(results.filter((r) => r.changed).length).toBe(1);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'PaymentChanged.v1' AND payload->>'paymentId' = $1 AND payload->>'change' = 'confirmed'`,
      [paymentId],
    );
    expect(events.rows).toHaveLength(1);
  });

  it('rejeita com motivo (2ª = no-op); cancela; valida motivo no boundary', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');

    const toReject = await charge(s, professionalId, patientId);
    const rejected = (await (
      await s.post(`/v1/payments/${toReject}/reject`, { reason: 'comprovante ilegível' }, jar)
    ).json()) as { changed: boolean; payment: { status: string; rejectedReason: string | null } };
    expect(rejected.changed).toBe(true);
    expect(rejected.payment.status).toBe('REJECTED');
    expect(rejected.payment.rejectedReason).toBe('comprovante ilegível');
    const rejectAgain = (await (
      await s.post(`/v1/payments/${toReject}/reject`, { reason: 'de novo' }, jar)
    ).json()) as { changed: boolean };
    expect(rejectAgain.changed).toBe(false);
    const badReason = await s.post(`/v1/payments/${toReject}/reject`, { reason: 'ab' }, jar);
    expect(badReason.status).toBe(400);

    const toCancel = await charge(s, professionalId, patientId);
    const cancelled = (await (
      await s.post(`/v1/payments/${toCancel}/cancel`, undefined, jar)
    ).json()) as { changed: boolean; payment: { status: string } };
    expect(cancelled.changed).toBe(true);
    expect(cancelled.payment.status).toBe('CANCELLED');

    // PENDING não estorna; CANCELLED não confirma (máquina de estados).
    const refundPending = await s.post(`/v1/payments/${toCancel}/refund`, undefined, jar);
    expect(refundPending.status).toBe(409);
    const confirmCancelled = await s.post(`/v1/payments/${toCancel}/confirm`, undefined, jar);
    expect(confirmCancelled.status).toBe(409);
  });

  it('estorna CONFIRMED→REFUNDED (2ª = no-op) e emite evento', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const paymentId = await charge(s, professionalId, patientId);
    await s.post(`/v1/payments/${paymentId}/confirm`, undefined, jar);

    const refunded = (await (
      await s.post(`/v1/payments/${paymentId}/refund`, undefined, jar)
    ).json()) as { changed: boolean; payment: { status: string } };
    expect(refunded.changed).toBe(true);
    expect(refunded.payment.status).toBe('REFUNDED');
    const again = (await (
      await s.post(`/v1/payments/${paymentId}/refund`, undefined, jar)
    ).json()) as { changed: boolean };
    expect(again.changed).toBe(false);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'PaymentChanged.v1' AND payload->>'paymentId' = $1 AND payload->>'change' = 'refunded'`,
      [paymentId],
    );
    expect(events.rows).toHaveLength(1);
  });

  it('criação: cobrança duplicada por compra → 409; paciente inativo → 422; valor inválido → 422', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const referenceId = kit.ids.next();

    await s.createPayment.execute({
      professionalId,
      patientId,
      reference: { type: 'purchase', id: referenceId },
      amountCents: 1000,
    });
    await expect(
      s.createPayment.execute({
        professionalId,
        patientId,
        reference: { type: 'purchase', id: referenceId },
        amountCents: 1000,
      }),
    ).rejects.toMatchObject({ code: 'PAYMENT_ALREADY_EXISTS' });

    await expect(
      s.createPayment.execute({
        professionalId,
        patientId: kit.ids.next(), // paciente de outro tenant/inexistente
        reference: { type: 'purchase', id: kit.ids.next() },
        amountCents: 1000,
      }),
    ).rejects.toMatchObject({ code: 'PATIENT_NOT_FOUND' });

    await expect(
      s.createPayment.execute({
        professionalId,
        patientId,
        reference: { type: 'purchase', id: kit.ids.next() },
        amountCents: 10.5,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_PAYMENT_AMOUNT' });

    await s.post(`/v1/patients/${patientId}/deactivate`, undefined, jar);
    await expect(
      s.createPayment.execute({
        professionalId,
        patientId,
        reference: { type: 'purchase', id: kit.ids.next() },
        amountCents: 1000,
      }),
    ).rejects.toMatchObject({ code: 'PATIENT_INACTIVE' });
  });

  it('anti-IDOR: pagamento de outro tenant → 404 neutro; paciente → 403; UUID inválido → 404', async () => {
    const s = await start();
    const a = await professionalSession(s);
    const patientId = await createPatientInTenant(s, a.jar, 'Maria Pag', 'maria.pag@exemplo.com');
    const paymentId = await charge(s, a.professionalId, patientId);

    const b = await professionalSession(s, 'psicologa-b@serena.local');
    const foreign = await s.get(`/v1/payments/${paymentId}`, b.jar);
    expect(foreign.status).toBe(404);
    expect(((await foreign.json()) as { code: string }).code).toBe('PAYMENT_NOT_FOUND');
    const foreignConfirm = await s.post(`/v1/payments/${paymentId}/confirm`, undefined, b.jar);
    expect(foreignConfirm.status).toBe(404);

    const patientJar = new CookieJar();
    await s.post('/v1/auth/register', {
      name: 'Paciente Sem Acesso',
      email: 'paciente.sem@exemplo.com',
      password: SENHA_NOVA,
    });
    await s.post(
      '/v1/auth/login',
      { email: 'paciente.sem@exemplo.com', password: SENHA_NOVA },
      patientJar,
    );
    const asPatient = await s.get('/v1/payments', patientJar);
    expect(asPatient.status).toBe(403);

    const badUuid = await s.get('/v1/payments/nao-e-uuid', a.jar);
    expect(badUuid.status).toBe(404);
    const badStatus = await s.get('/v1/payments?status=OVERDUE', a.jar);
    expect(badStatus.status).toBe(400);
  });
});
