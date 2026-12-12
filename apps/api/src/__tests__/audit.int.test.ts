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
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';
import { CREDITS_TOKENS } from '../modules/credits/public-api';
import type { ExpireDueLots } from '../modules/credits/public-api';
import { PAYMENTS_TOKENS } from '../modules/payments/public-api';
import type { CreatePayment } from '../modules/payments/public-api';

/**
 * F4.1 — módulo `audit` (M12): trilha imutável de ações administrativas com
 * "quem, o quê, quando", encadeamento por hash e append-only por trigger.
 * Fluxo real: ações HTTP da profissional → entradas com ator; job de expiração
 * → entrada system; UPDATE/DELETE revogados pelo banco; cadeia verificável.
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-aud@serena.local';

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

interface AuditEntryView {
  id: string;
  occurredAt: string;
  actorKind: string;
  actorId: string | null;
  role: string;
  action: string;
  entityType: string;
  entityId: string;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  reason: string | null;
  source: string;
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
  const call = async (method: string, path: string, jar: CookieJar | undefined, body?: unknown) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    jar?.capture(res);
    return res;
  };
  return {
    base,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    expireDue: app.get<ExpireDueLots>(CREDITS_TOKENS.EXPIRE_DUE),
    createPayment: app.get<CreatePayment>(PAYMENTS_TOKENS.CREATE),
    call,
  };
}

type S = Awaited<ReturnType<typeof start>>;

async function professionalSession(s: S) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. Aud',
    password: SENHA_INICIAL,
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
    actor: { professionalId: string; userId: string };
  };
  return { jar, professionalId: me.actor.professionalId, userId: me.actor.userId };
}

async function createPatientInTenant(s: S, jar: CookieJar, fullName: string, email: string) {
  const res = await s.call('POST', '/v1/patients', jar, { fullName, email });
  expect(res.status).toBe(201);
  return ((await res.json()) as { patientId: string }).patientId;
}

async function listAudit(s: S, jar: CookieJar, query = '') {
  const res = await s.call('GET', `/v1/audit${query}`, jar);
  expect(res.status).toBe(200);
  return (await res.json()) as { items: AuditEntryView[]; nextBefore: string | null };
}

describe('AUDIT F4.1 — trilha imutável (M12, §7: quem/o quê/quando)', () => {
  it('ação administrativa HTTP gera entrada com ator, before/after e motivo', async () => {
    const s = await start();
    const { jar, professionalId, userId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Aud', 'maria.aud@exemplo.com');

    // 1) Grade de disponibilidade
    const rules = await s.call('PUT', '/v1/availability/rules', jar, {
      rules: [{ weekday: 1, startMinute: 8 * 60, endMinute: 12 * 60 }],
    });
    expect(rules.status).toBe(200);

    // 2) Política de cancelamento (bump de versão)
    const policy = await s.call('PUT', '/v1/cancellation-policy', jar, { windowHours: 48 });
    expect(policy.status).toBe(200);

    // 3) Catálogo: cria + edita
    const created = await s.call('POST', '/v1/packages', jar, {
      name: 'Sessão Única',
      sessions: 1,
      sessionDurationMin: 50,
      totalPriceCents: 15000,
      validityDays: 60,
    });
    expect(created.status).toBe(201);
    const { templateId } = (await created.json()) as { templateId: string };
    const patched = await s.call('PATCH', `/v1/packages/${templateId}`, jar, {
      expectedVersion: 1,
      totalPriceCents: 18000,
    });
    expect(patched.status).toBe(200);

    // 4) Paciente: desativa + reativa
    expect((await s.call('POST', `/v1/patients/${patientId}/deactivate`, jar)).status).toBe(200);
    expect((await s.call('POST', `/v1/patients/${patientId}/reactivate`, jar)).status).toBe(200);

    // 5) Ajuste manual de créditos (lote já vencido — alimenta o job depois)
    const adjust = await s.call('POST', '/v1/credits/manual-adjust', jar, {
      patientId,
      quantity: 2,
      reason: 'Cortesia de teste',
      expiresAt: '2027-01-31T12:00:00Z', // futuro fixo (determinístico, sem Date.now)
    });
    expect(adjust.status).toBe(201);

    // 6) Pagamento confirmado (via use case do purchases + HTTP)
    const { paymentId } = await s.createPayment.execute({
      professionalId,
      patientId,
      reference: { type: 'purchase', id: kit.ids.next() },
      amountCents: 15000,
    });
    expect((await s.call('POST', `/v1/payments/${paymentId}/confirm`, jar)).status).toBe(200);

    const { items } = await listAudit(s, jar);
    const byAction = new Map(items.map((e) => [e.action, e]));

    // Quem: ator professional com id da conta e tenant certo
    for (const e of items) {
      expect(e.actorKind).toBe('professional');
      expect(e.actorId).toBe(userId);
      expect(e.entityId).toBeTruthy();
    }
    expect(byAction.get('availability.rules.replaced')?.after).toEqual({ ruleCount: 1 });
    expect(byAction.get('cancellation-policy.updated')?.before).toMatchObject({ windowHours: 24 });
    expect(byAction.get('cancellation-policy.updated')?.after).toMatchObject({ windowHours: 48 });
    expect(byAction.get('catalog.template.created')).toBeDefined();
    expect(byAction.get('catalog.template.updated')?.after).toEqual({ totalPriceCents: 18000 });
    expect(byAction.get('patients.patient.deactivated')).toBeDefined();
    expect(byAction.get('patients.patient.reactivated')).toBeDefined();
    expect(byAction.get('credits.lot.adjusted')?.after).toMatchObject({ quantity: 2 });
    const confirmed = byAction.get('payments.payment.confirmed');
    expect(confirmed?.before).toMatchObject({ status: 'PENDING' });
    expect(confirmed?.after).toMatchObject({ status: 'CONFIRMED' });

    // Filtro por ação e por entidade
    const onlyPayments = await listAudit(s, jar, '?action=payments.payment.confirmed');
    expect(onlyPayments.items).toHaveLength(1);
    const onlyPatient = await listAudit(s, jar, `?entityId=${patientId}`);
    expect(onlyPatient.items.every((e) => e.entityId === patientId)).toBe(true);
    expect(onlyPatient.items.length).toBeGreaterThanOrEqual(2);

    // Paginacao: limit=1 com cursor
    const page1 = await listAudit(s, jar, '?limit=1');
    expect(page1.items).toHaveLength(1);
    expect(page1.nextBefore).toBeTruthy();
    const page2 = await listAudit(s, jar, `?limit=1&before=${page1.nextBefore}`);
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0]!.id).not.toBe(page1.items[0]!.id);
  });

  it('job de expiração gera entrada system (source job) via dispatcher', async () => {
    const s = await start();
    const { jar, professionalId } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Job', 'maria.job@exemplo.com');

    // Lote já vencido (clock do kit fixo em 2026-12-09 12:00Z; expiração antes disso)
    const adjust = await s.call('POST', '/v1/credits/manual-adjust', jar, {
      patientId,
      quantity: 3,
      reason: 'Lote para expirar',
      expiresAt: '2026-12-08T00:00:00Z',
    });
    expect(adjust.status).toBe(201);

    await s.expireDue.execute();
    await s.dispatcher.dispatchBatch();

    const { items } = await listAudit(s, jar);
    const expired = items.find((e) => e.action === 'credits.lot.expired');
    expect(expired).toBeDefined();
    expect(expired?.actorKind).toBe('system');
    expect(expired?.actorId).toBeNull();
    expect(expired?.role).toBe('SYSTEM');
    expect(expired?.source).toBe('job');
    expect(expired?.after).toMatchObject({ quantity: 3 });
    // A entrada do ajuste (use-case) continua presente junto da do job
    expect(items.some((e) => e.action === 'credits.lot.adjusted')).toBe(true);
    expect(professionalId).toBeTruthy();
  });

  it('cadeia de hash verifica íntegra e detecta adulteração; UPDATE/DELETE bloqueados', async () => {
    const s = await start();
    const { jar } = await professionalSession(s);
    const patientId = await createPatientInTenant(s, jar, 'Maria Chain', 'maria.chain@exemplo.com');
    expect((await s.call('POST', '/v1/patients/' + patientId + '/deactivate', jar)).status).toBe(
      200,
    );

    const chainOk = await s.call('GET', '/v1/audit/chain', jar);
    expect(chainOk.status).toBe(200);
    const ok = (await chainOk.json()) as { ok: boolean; checked: number };
    expect(ok.ok).toBe(true);
    expect(ok.checked).toBeGreaterThanOrEqual(1);

    // UPDATE/DELETE revogados pelo trigger (append-only estrutural)
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    try {
      await pool.query('UPDATE audit.audit_log SET reason = $1', ['motivo-falsificado']);
      expect.unreachable('UPDATE deve ser bloqueado pelo trigger');
    } catch (err) {
      expect(String(err)).toContain('append-only');
    }
    try {
      await pool.query('DELETE FROM audit.audit_log');
      expect.unreachable('DELETE deve ser bloqueado pelo trigger');
    } catch (err) {
      expect(String(err)).toContain('append-only');
    }

    // Adulteração por fora do trigger (disabled aqui APENAS para simular bypass):
    // o verificador da cadeia precisa acusar quebra.
    await pool.query('ALTER TABLE audit.audit_log DISABLE TRIGGER audit_append_only');
    await pool.query("UPDATE audit.audit_log SET reason = 'motivo-falsificado'");
    await pool.query('ALTER TABLE audit.audit_log ENABLE TRIGGER audit_append_only');

    const chainBroken = await s.call('GET', '/v1/audit/chain', jar);
    const broken = (await chainBroken.json()) as {
      ok: boolean;
      checked: number;
      brokenAt: string | null;
      brokenWhy: string | null;
    };
    expect(broken.ok).toBe(false);
    expect(broken.brokenAt).toBeTruthy();
    expect(broken.brokenWhy).toContain('row_hash');
    await pool.end();
  });

  it('sessão de paciente não lê a trilha (403) e sem sessão recebe 401', async () => {
    const s = await start();
    await professionalSession(s);
    // Sem sessão
    const anon = await s.call('GET', '/v1/audit', undefined);
    expect(anon.status).toBe(401);
    // Paciente autenticado
    const jarPac = new CookieJar();
    const reg = await s.call('POST', '/v1/auth/register', jarPac, {
      name: 'Pac Aud',
      email: 'pac.aud@exemplo.com',
      password: 'Senha#Forte#2026',
    });
    expect([201, 409]).toContain(reg.status);
    const login = await s.call('POST', '/v1/auth/login', jarPac, {
      email: 'pac.aud@exemplo.com',
      password: 'Senha#Forte#2026',
    });
    expect(login.status).toBe(200);
    const forbidden = await s.call('GET', '/v1/audit', jarPac);
    expect(forbidden.status).toBe(403);
  });
});
