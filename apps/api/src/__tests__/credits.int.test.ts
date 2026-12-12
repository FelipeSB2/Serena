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
import { CREDITS_TOKENS } from '../modules/credits/public-api';
import type { GrantCredits, ExpireDueLots } from '../modules/credits/public-api';

/**
 * F2.2 — módulo `credits` (M07): lotes com validade (D-03) e ledger append-only.
 * Cobertura do plano §5: conservação de lotes (guardas no banco), idempotência
 * do grant (reentrega e corrida real com Promise.all), job de expiração
 * idempotente (rodar 2× = mesmo resultado) e superfície HTTP (/me, ajuste manual).
 * O relógio da API é sobrescrito por um FixedClock para expiração determinística.
 */
const kit = createKit();
/** Relógio da API sobreposto: fixo (determinístico) mas ANCORADO no agora real — o
 *  guard de sessão consulta now() do BANCO, então um relógio fixo no passado
 *  mataria a sessão; aqui só o avanço é congelado. */
// A leitura direta do relógio do sistema abaixo é intencional e local a este teste.
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-cred@serena.local';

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
    grant: app.get<GrantCredits>(CREDITS_TOKENS.GRANT),
    expireDue: app.get<ExpireDueLots>(CREDITS_TOKENS.EXPIRE_DUE),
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
    displayName: 'Dra. Cred',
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
): Promise<{ patientId: string; patientJar: CookieJar }> {
  const res = await s.post(
    '/v1/patients',
    { fullName: 'Maria Cred', email: 'maria.cred@exemplo.com' },
    jar,
  );
  const patientId = ((await res.json()) as { patientId: string }).patientId;

  // Paciente cria a conta, loga e se autocadastra → adota a linha offline (claim).
  await s.post('/v1/auth/register', {
    name: 'Maria Cred',
    email: 'maria.cred@exemplo.com',
    password: SENHA_NOVA,
  });
  const patientJar = new CookieJar();
  await s.post(
    '/v1/auth/login',
    { email: 'maria.cred@exemplo.com', password: SENHA_NOVA },
    patientJar,
  );
  const claim = await s.post('/v1/patients', { fullName: 'Maria Cred' }, patientJar);
  expect(claim.status).toBe(201);
  return { patientId, patientJar };
}

describe('CREDITS F2.2 — grant, conservação e idempotência (M07)', () => {
  it('grant cria lote 100% disponível + lançamento GRANT + evento; saldo soma', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId, patientJar } = await patientInTenant(s, jar);

    const { lotId, replayed } = await s.grant.execute({
      professionalId,
      patientId,
      origin: 'PURCHASE',
      quantity: 8,
      reason: 'Pacote Essencial confirmado',
      actor: 'purchase:p-1',
      expiresAt: new Date('2027-01-01T00:00:00Z'),
    });
    expect(replayed).toBe(false);

    const me = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number; total?: number };
      lots: Array<{ id: string; available: number; total: number; origin: string }>;
    };
    expect(me.balance.available).toBe(8);
    expect(me.lots[0]!.id).toBe(lotId);
    expect(me.lots[0]!.origin).toBe('PURCHASE');

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'CreditsGranted.v1' AND payload->>'lotId' = $1`,
      [lotId],
    );
    expect(events.rows).toHaveLength(1);
  });

  it('grant idempotente: reentrega devolve o MESMO lote (replayed) sem duplicar', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId } = await patientInTenant(s, jar);

    const compraId = kit.ids.next();
    const first = await s.grant.execute({
      professionalId,
      patientId,
      purchaseId: compraId,
      origin: 'PURCHASE',
      quantity: 4,
      reason: 'Pacote Essencial',
      actor: `purchase:${compraId}`,
    });
    expect(first.replayed).toBe(false);

    const second = await s.grant.execute({
      professionalId,
      patientId,
      purchaseId: compraId, // mesma chave => replay
      origin: 'PURCHASE',
      quantity: 4,
      reason: 'Pacote Essencial',
      actor: `purchase:${compraId}`,
    });
    expect(second.replayed).toBe(true);
    expect(second.lotId).toBe(first.lotId);

    const lots = await kit.pool.query(`SELECT * FROM credits.credit_lots`);
    const entries = await kit.pool.query(
      `SELECT * FROM credits.ledger_entries WHERE idempotency_key = $1`,
      [`grant:${compraId}`],
    );
    expect(lots.rows).toHaveLength(1);
    expect(entries.rows).toHaveLength(1);
  });

  it('N grants concorrentes com a mesma chave → exatamente 1 lote e 1 lançamento', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId } = await patientInTenant(s, jar);

    const raceCompraId = kit.ids.next();
    const results = await Promise.all(
      Array.from({ length: 6 }, () =>
        s.grant.execute({
          professionalId,
          patientId,
          purchaseId: raceCompraId,
          origin: 'PURCHASE',
          quantity: 10,
          reason: 'Corrida de confirmação dupla',
          actor: `purchase:${raceCompraId}`,
        }),
      ),
    );
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
    expect(new Set(results.map((r) => r.lotId)).size).toBe(1);

    const lots = await kit.pool.query(`SELECT total FROM credits.credit_lots`);
    expect(lots.rows).toHaveLength(1);
    expect(lots.rows[0]!.total).toBe(10);
    const entries = await kit.pool.query(
      `SELECT count(*)::int AS n FROM credits.ledger_entries WHERE idempotency_key = $1`,
      [`grant:${raceCompraId}`],
    );
    expect(entries.rows[0]!.n).toBe(1);
  });

  it('guardas do banco: conservação, contadores ≥ 0 e ledger append-only', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId } = await patientInTenant(s, jar);
    const { lotId } = await s.grant.execute({
      professionalId,
      patientId,
      origin: 'BONUS',
      quantity: 5,
      reason: 'cortesia de teste',
      actor: 'professional:x',
    });

    // Conservação: available+reserved+consumed+expired deve continuar = total.
    await expect(
      kit.pool.query(`UPDATE credits.credit_lots SET available = 3 WHERE id = $1`, [lotId]),
    ).rejects.toThrow(/lot_conservation/);

    // Contador negativo é barrado (D-04: nunca saldo negativo).
    await expect(
      kit.pool.query(`UPDATE credits.credit_lots SET available = -1, consumed = 6 WHERE id = $1`, [
        lotId,
      ]),
    ).rejects.toThrow();

    // Ledger append-only: UPDATE e DELETE revogados por trigger.
    await expect(kit.pool.query(`UPDATE credits.ledger_entries SET quantity = 99`)).rejects.toThrow(
      /append-only/,
    );
    await expect(kit.pool.query(`DELETE FROM credits.ledger_entries`)).rejects.toThrow(
      /append-only/,
    );
  });
});

describe('CREDITS F2.2 — job expireDue (D-03 validade própria)', () => {
  it('lote vencido perde o saldo com lançamento EXPIRE + evento; rodar 2× é idempotente', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId } = await patientInTenant(s, jar);

    const vencido = await s.grant.execute({
      professionalId,
      patientId,
      origin: 'PURCHASE',
      quantity: 6,
      reason: 'Pacote vencido',
      actor: 'purchase:venc-1',
      expiresAt: new Date('2026-12-01T00:00:00Z'), // antes do relógio fixo (ancorado no agora)
    });
    const vivo = await s.grant.execute({
      professionalId,
      patientId,
      origin: 'PURCHASE',
      quantity: 3,
      reason: 'Pacote vigente',
      actor: 'purchase:vivo-1',
      expiresAt: new Date('2027-06-01T00:00:00Z'),
    });

    const first = await s.expireDue.execute();
    expect(first.lots).toBe(1);
    expect(first.expired).toBe(6);

    const second = await s.expireDue.execute(); // idempotente
    expect(second.lots).toBe(0);

    const lotVencido = await kit.pool.query<{
      available: number;
      expired: number;
      total: number;
    }>(`SELECT available, expired, total FROM credits.credit_lots WHERE id = $1`, [vencido.lotId]);
    expect(lotVencido.rows[0]).toMatchObject({ available: 0, expired: 6, total: 6 });

    const lotVivo = await kit.pool.query<{ available: number }>(
      `SELECT available FROM credits.credit_lots WHERE id = $1`,
      [vivo.lotId],
    );
    expect(lotVivo.rows[0]!.available).toBe(3);

    const entries = await kit.pool.query(
      `SELECT * FROM credits.ledger_entries WHERE lot_id = $1 AND operation = 'EXPIRE'`,
      [vencido.lotId],
    );
    expect(entries.rows).toHaveLength(1);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query(
      `SELECT payload FROM platform.outbox WHERE type = 'CreditsExpired.v1' AND payload->>'lotId' = $1`,
      [vencido.lotId],
    );
    expect(events.rows).toHaveLength(1);
  });
});

describe('CREDITS F2.2 — HTTP (saldo do paciente e ajuste manual)', () => {
  it('GET /v1/credits/me + histórico; profissional não usa /me; ajuste manual cria lote', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const { patientId, patientJar } = await patientInTenant(s, jar);

    await s.grant.execute({
      professionalId,
      patientId,
      origin: 'PURCHASE',
      quantity: 8,
      reason: 'Pacote Essencial',
      actor: 'purchase:p-2',
    });

    const me = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number; consumed: number; expired: number; reserved: number };
      lots: Array<{ total: number; origin: string }>;
    };
    expect(me.balance.available).toBe(8);
    expect(me.lots).toHaveLength(1);

    const history = (await (await s.get('/v1/credits/me/history', patientJar)).json()) as {
      items: Array<{ operation: string; quantity: number; reason: string }>;
      operations: string[];
    };
    expect(history.items).toHaveLength(1);
    expect(history.items[0]!.operation).toBe('GRANT');
    expect(history.operations).toContain('REVERSE');

    // Psicóloga não acessa /me (é do paciente).
    const proMe = await s.get('/v1/credits/me', jar);
    expect(proMe.status).toBe(403);

    // Ajuste manual: cortesia auditável com origem ADJUSTMENT.
    const adjust = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 2, reason: 'cortesia por atraso da psicóloga' },
      jar,
    );
    expect(adjust.status).toBe(201);
    const lot = ((await adjust.json()) as { lot: { origin: string; available: number } }).lot;
    expect(lot.origin).toBe('ADJUSTMENT');
    expect(lot.available).toBe(2);

    const me2 = (await (await s.get('/v1/credits/me', patientJar)).json()) as {
      balance: { available: number };
      lots: unknown[];
    };
    expect(me2.balance.available).toBe(10);
    expect(me2.lots).toHaveLength(2);

    // Validações: paciente de outro tenant, quantidade e motivo.
    const foreign = await s.post(
      '/v1/credits/manual-adjust',
      { patientId: kit.ids.next(), quantity: 1, reason: 'paciente inexistente' },
      jar,
    );
    expect(foreign.status).toBe(400);
    expect(((await foreign.json()) as { code: string }).code).toBe('PATIENT_NOT_FOUND');
    const badQty = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 0, reason: 'quantidade inválida' },
      jar,
    );
    expect(badQty.status).toBe(400);
    const badReason = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 1, reason: 'ab' },
      jar,
    );
    expect(badReason.status).toBe(400);

    // Paciente não ajusta créditos.
    const asPatient = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 1, reason: 'tentativa do paciente' },
      patientJar,
    );
    expect(asPatient.status).toBe(403);
  });
});
