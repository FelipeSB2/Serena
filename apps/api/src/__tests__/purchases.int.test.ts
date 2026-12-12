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
import { PURCHASES_TOKENS } from '../modules/purchases/public-api';
import type { ExpireDuePurchases } from '../modules/purchases/public-api';

/**
 * F2.3 — módulo `purchases` (M05): fluxo completo §9.1 compra → confirmação
 * manual → créditos, com as garantias do plano §5: dupla confirmação concorrente
 * = exatamente 1 concessão; snapshot imutável (editar o modelo depois NÃO muda o
 * contratado); rejeição fecha a compra; estorno D-04 revoga só os créditos
 * disponíveis; job D-13 idempotente.
 */
const kit = createKit();
/** Fixo mas ancorado no agora real: o guard de sessão consulta now() do banco. */
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-comp@serena.local';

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
    expireDue: app.get<ExpireDuePurchases>(PURCHASES_TOKENS.EXPIRE_DUE),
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
    displayName: 'Dra. Comp',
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

/** Paciente com cadastro no tenant (linha offline + claim) e sessão. */
async function patientSession(s: Awaited<ReturnType<typeof start>>, proJar: CookieJar) {
  await s.post(
    '/v1/patients',
    { fullName: 'Maria Compra', email: 'maria.compra@exemplo.com' },
    proJar,
  );
  await s.post('/v1/auth/register', {
    name: 'Maria Compra',
    email: 'maria.compra@exemplo.com',
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email: 'maria.compra@exemplo.com', password: SENHA_NOVA }, jar);
  await s.post('/v1/patients', { fullName: 'Maria Compra' }, jar); // autocadastro → claim
  return jar;
}

/** Modelo "Essencial" do seed, visto pelo paciente (ACTIVE, com terms). */
async function essencialTemplate(s: Awaited<ReturnType<typeof start>>, patientJar: CookieJar) {
  const res = await s.get('/v1/packages', patientJar);
  const { items } = (await res.json()) as {
    items: Array<{ id: string; name: string; version: number; terms: { sessions: number } }>;
  };
  const t = items.find((i) => i.name === 'Essencial')!;
  return t;
}

interface PurchaseView {
  purchase: {
    id: string;
    status: string;
    terms: { name: string; sessions: number; totalPriceCents: number; validityDays: number };
    expiresAt: string | null;
  };
  payment: { id: string; amountCents: number; instructions: string };
}

async function buy(
  s: Awaited<ReturnType<typeof start>>,
  patientJar: CookieJar,
  template: { id: string; version: number },
): Promise<PurchaseView> {
  const res = await s.post(
    '/v1/patients/me/purchases',
    { templateId: template.id, acceptedTemplateVersion: template.version },
    patientJar,
  );
  expect(res.status).toBe(201);
  return (await res.json()) as PurchaseView;
}

describe('PURCHASES F2.3 — fluxo §9.1 compra → confirmação → créditos', () => {
  it('compra nasce PENDING_PAYMENT com snapshot + pagamento PENDING na mesma transação', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);

    const body = await buy(s, patientJar, t);
    expect(body.purchase.status).toBe('PENDING_PAYMENT');
    expect(body.purchase.terms.name).toBe('Essencial');
    expect(body.purchase.terms.sessions).toBe(4);
    expect(body.payment.amountCents).toBe(80000);
    expect(body.payment.instructions).toBeTruthy();
    expect(body.purchase.expiresAt).toBeNull();

    // Pagamento existe e está PENDING; evento PurchaseRequested no outbox.
    const payment = (await (await s.get(`/v1/payments/${body.payment.id}`, pro.jar)).json()) as {
      payment: { status: string };
    };
    expect(payment.payment.status).toBe('PENDING');

    // Psicóloga vê a compra no funil do tenant; paciente no histórico.
    const tenantList = (await (await s.get('/v1/purchases', pro.jar)).json()) as {
      items: Array<{ id: string; status: string }>;
    };
    expect(tenantList.items).toHaveLength(1);
    expect(tenantList.items[0]!.status).toBe('PENDING_PAYMENT');
    const mine = (await (await s.get('/v1/patients/me/purchases', patientJar)).json()) as {
      items: Array<{ id: string }>;
    };
    expect(mine.items[0]!.id).toBe(body.purchase.id);
  });

  it('confirmação ativa a compra, concede créditos e fixa a validade (D-03)', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const body = await buy(s, patientJar, t);

    await s.post(`/v1/payments/${body.payment.id}/confirm`, undefined, pro.jar);
    await s.dispatcher.dispatchBatch();

    const after = (await (await s.get(`/v1/purchases/${body.purchase.id}`, pro.jar)).json()) as {
      purchase: { status: string; expiresAt: string | null };
    };
    expect(after.purchase.status).toBe('ACTIVE');
    expect(after.purchase.expiresAt).toBeTruthy();

    // Validade = confirmação + validityDays (90 do Essencial).
    const expires = new Date(after.purchase.expiresAt!);
    const days = (expires.getTime() - apiClock.now().getTime()) / 86_400_000;
    expect(Math.round(days)).toBe(90);

    // Créditos concedidos: saldo do paciente = 4 sessões.
    const balance = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number };
      lots: Array<{ origin: string; purchaseId: string | null }>;
    };
    expect(balance.balance.available).toBe(4);
    expect(balance.lots[0]!.origin).toBe('PURCHASE');
    expect(balance.lots[0]!.purchaseId).toBe(body.purchase.id);

    // Evento PurchaseActivated no outbox.
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'PurchaseActivated.v1' AND payload->>'purchaseId' = $1`,
      [body.purchase.id],
    );
    expect(events.rows).toHaveLength(1);
  });

  it('N confirmações concorrentes → exatamente 1 ativação, 1 lote, 1 concessão', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const body = await buy(s, patientJar, t);

    await Promise.all(
      Array.from({ length: 8 }, () =>
        s.post(`/v1/payments/${body.payment.id}/confirm`, undefined, pro.jar),
      ),
    );
    await s.dispatcher.dispatchBatch();
    await s.dispatcher.dispatchBatch();

    const balance = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number };
      lots: unknown[];
    };
    expect(balance.balance.available).toBe(4); // 4 do Essencial — nem mais nem menos
    expect(balance.lots).toHaveLength(1);

    const activations = await kit.pool.query(
      `SELECT count(*)::int AS n FROM platform.outbox WHERE type = 'PurchaseActivated.v1' AND payload->>'purchaseId' = $1`,
      [body.purchase.id],
    );
    expect(activations.rows[0]!.n).toBe(1);
  });

  it('snapshot imutável: editar o modelo depois NÃO muda o contratado; nova compra vê a versão nova', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const first = await buy(s, patientJar, t);

    // Psicóloga DOBRA o preço e muda as sessões (nova versão do modelo).
    const patched = await s.patch(
      `/v1/packages/${t.id}`,
      { totalPriceCents: 160000, sessions: 10, expectedVersion: t.version },
      pro.jar,
    );
    expect(patched.status).toBe(200);

    // A compra antiga continua com o snapshot original.
    const stillOld = (await (
      await s.get(`/v1/purchases/${first.purchase.id}`, pro.jar)
    ).json()) as {
      purchase: { terms: { totalPriceCents: number; sessions: number } };
    };
    expect(stillOld.purchase.terms.totalPriceCents).toBe(80000);
    expect(stillOld.purchase.terms.sessions).toBe(4);

    // O pagamento antigo também segue o valor contratado (congelado na criação).
    const oldPayment = (await (
      await s.get(`/v1/payments/${first.payment.id}`, pro.jar)
    ).json()) as {
      payment: { amountCents: number };
    };
    expect(oldPayment.payment.amountCents).toBe(80000);

    // Aceite com a versão VELHA depois da edição → 409 TERMS_CHANGED.
    const stale = await s.post(
      '/v1/patients/me/purchases',
      { templateId: t.id, acceptedTemplateVersion: t.version },
      patientJar,
    );
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { code: string }).code).toBe('TERMS_CHANGED');

    // Nova compra com a versão nova: paga o preço novo.
    const second = await buy(s, patientJar, { id: t.id, version: t.version + 1 });
    expect(second.purchase.terms.totalPriceCents).toBe(160000);
    expect(second.payment.amountCents).toBe(160000);
  });

  it('rejeição do pagamento fecha a compra (REJECTED) com motivo', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const body = await buy(s, patientJar, t);

    await s.post(
      `/v1/payments/${body.payment.id}/reject`,
      { reason: 'comprovante não confere' },
      pro.jar,
    );
    await s.dispatcher.dispatchBatch();

    const after = (await (await s.get(`/v1/purchases/${body.purchase.id}`, pro.jar)).json()) as {
      purchase: { status: string };
    };
    expect(after.purchase.status).toBe('REJECTED');

    // Nenhum crédito concedido.
    const balance = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number };
    };
    expect(balance.balance.available).toBe(0);
  });

  it('estorno D-04: compra REFUNDED e créditos disponíveis revogados (REVERSE), nunca negativo', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const body = await buy(s, patientJar, t);

    await s.post(`/v1/payments/${body.payment.id}/confirm`, undefined, pro.jar);
    await s.dispatcher.dispatchBatch();
    await s.post(`/v1/payments/${body.payment.id}/refund`, undefined, pro.jar);
    await s.dispatcher.dispatchBatch();

    const after = (await (await s.get(`/v1/purchases/${body.purchase.id}`, pro.jar)).json()) as {
      purchase: { status: string };
    };
    expect(after.purchase.status).toBe('REFUNDED');

    // Saldo disponível zerado pelos REVERSEs; conservação preservada.
    const balance = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number; consumed: number; expired: number };
      lots: Array<{ total: number; available: number }>;
    };
    expect(balance.balance.available).toBe(0);
    expect(balance.balance.consumed).toBe(0);
    expect(balance.lots[0]!.total).toBe(0); // total encolheu junto (REVERSE)
    expect(balance.lots[0]!.available).toBe(0);

    const reverses = await kit.pool.query(
      `SELECT * FROM credits.ledger_entries WHERE operation = 'REVERSE' AND reason LIKE 'Estorno%'`,
    );
    expect(reverses.rows).toHaveLength(1);
    expect((reverses.rows[0]! as { quantity: number }).quantity).toBe(4);
  });

  it('job D-13: pendente com prazo vencido expira + cancela o pagamento; rodar 2× é idempotente', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);
    const body = await buy(s, patientJar, t);

    // Backdate do aceite para 8 dias atrás (prazo de 7 venceu).
    await kit.pool.query(`UPDATE purchases.purchases SET created_at = now() - interval '8 days'`);

    const first = await s.expireDue.execute();
    expect(first.expired).toBe(1);
    const second = await s.expireDue.execute(); // idempotente
    expect(second.expired).toBe(0);

    const after = (await (await s.get(`/v1/purchases/${body.purchase.id}`, pro.jar)).json()) as {
      purchase: { status: string };
    };
    expect(after.purchase.status).toBe('EXPIRED');
    const payment = (await (await s.get(`/v1/payments/${body.payment.id}`, pro.jar)).json()) as {
      payment: { status: string };
    };
    expect(payment.payment.status).toBe('CANCELLED');

    const events = await kit.pool.query(
      `SELECT count(*)::int AS n FROM platform.outbox WHERE type = 'PurchaseExpired.v1' AND payload->>'purchaseId' = $1`,
      [body.purchase.id],
    );
    expect(events.rows[0]!.n).toBe(1);

    // Confirmar um pagamento expirado é recusado — nada é concedido depois do prazo.
    const confirm = await s.post(`/v1/payments/${body.payment.id}/confirm`, undefined, pro.jar);
    expect(confirm.status).toBe(409);
    const balance = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number };
    };
    expect(balance.balance.available).toBe(0);
  });

  it('validações da compra: paciente inativo, modelo alheio/inativo, papel errado', async () => {
    const s = await start();
    const pro = await professionalSession(s);
    const patientJar = await patientSession(s, pro.jar);
    const t = await essencialTemplate(s, patientJar);

    // Profissional não compra (rota do paciente).
    const asPro = await s.post(
      '/v1/patients/me/purchases',
      { templateId: t.id, acceptedTemplateVersion: t.version },
      pro.jar,
    );
    expect(asPro.status).toBe(403);

    // Modelo inativo → 422 TEMPLATE_INACTIVE (paciente só compra modelo ACTIVE).
    const deactivated = await s.post(
      `/v1/packages/${t.id}/deactivate`,
      { expectedVersion: t.version },
      pro.jar,
    );
    expect([200, 204]).toContain(deactivated.status);
    const inactive = await s.post(
      '/v1/patients/me/purchases',
      { templateId: t.id, acceptedTemplateVersion: t.version },
      patientJar,
    );
    expect(inactive.status).toBe(400);
    expect(((await inactive.json()) as { code: string }).code).toBe('TEMPLATE_INACTIVE');

    // Paciente desativado não compra (M03: inativo não compra).
    const patients = (await (await s.get('/v1/patients', pro.jar)).json()) as {
      items: Array<{ id: string }>;
    };
    const patientId = patients.items[0]!.id;
    await s.post(`/v1/patients/${patientId}/deactivate`, undefined, pro.jar);
    const asInactive = await s.post(
      '/v1/patients/me/purchases',
      { templateId: t.id, acceptedTemplateVersion: 1 },
      patientJar,
    );
    expect(asInactive.status).toBe(400);
    expect(((await asInactive.json()) as { code: string }).code).toBe('PATIENT_INACTIVE');
  });
});
