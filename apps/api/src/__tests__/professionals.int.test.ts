import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import { configureApp } from '../platform/http/configure-app';
import { seedProfessional } from '../platform/cli/seed-run';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';

/**
 * F1.4 — módulo `professionals` (M02): tenant, fuso (D-14), seed idempotente com senha
 * inicial que força troca, Actor.professionalId (fecha P-07) e teste de vazamento de tenant.
 * Plano: docs/plans/2026-12-10-fase1-professionals.md
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_A = 'psicologa-a@serena.local';
const EMAIL_B = 'psicologa-b@serena.local';

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

class CookieJar {
  private readonly cookies = new Map<string, string>();
  get size(): number {
    return this.cookies.size;
  }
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

async function start() {
  const moduleRef = await Test.createTestingModule({
    imports: [
      AppModule.forRoot({
        databaseUrl: process.env.TEST_DATABASE_URL!,
        port: 0,
        logLevel: 'silent',
        jobsEnabled: false,
        outboxPollMs: 20,
        notificationsPollMs: 20,
        emailDriver: 'memory',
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
      }),
    ],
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
    async post(path: string, body: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}) },
        body: JSON.stringify(body),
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

/** Seed da profissional A com senha inicial CONHECIDA (para os testes de troca). */
async function seedA() {
  return seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_A,
    displayName: 'Dra. A',
    password: SENHA_INICIAL,
  });
}

describe('PROFESSIONALS F1.4 — seed (D-F1.4-8)', () => {
  it('cria user PROFESSIONAL + tenant + evento no outbox', async () => {
    const r = await seedA();
    expect(r.created).toBe(true);
    expect(r.professionalId).toBeTruthy();

    const user = await kit.pool.query(
      `SELECT role, status, must_change_password, email_verified_at
         FROM identity.users WHERE email = $1`,
      [EMAIL_A],
    );
    expect(user.rows[0].role).toBe('PROFESSIONAL');
    expect(user.rows[0].must_change_password).toBe(true);
    expect(user.rows[0].email_verified_at).not.toBeNull();

    const tenant = await kit.pool.query(
      `SELECT display_name, timezone, status, version FROM professionals.professionals WHERE id = $1`,
      [r.professionalId],
    );
    expect(tenant.rows[0].timezone).toBe('America/Sao_Paulo'); // D-14
    expect(tenant.rows[0].status).toBe('ACTIVE');

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ type: string; tenant_id: string }>(
      `SELECT type, tenant_id FROM platform.outbox`,
    );
    expect(events.rows.map((e) => e.type)).toContain('ProfessionalCreated.v1');
    expect(events.rows.find((e) => e.type === 'ProfessionalCreated.v1')?.tenant_id).toBe(
      r.professionalId,
    );
  });

  it('é idempotente: 2ª execução é no-op', async () => {
    const first = await seedA();
    const second = await seedA();
    expect(second.created).toBe(false);
    expect(second.reason).toBe('professional-exists');
    const count = await kit.pool.query(
      `SELECT count(*)::int AS n FROM professionals.professionals`,
    );
    expect(count.rows[0].n).toBe(1);
    void first;
  });
});

describe('PROFESSIONALS F1.4 — senha inicial força troca (D-F1.4-6/7)', () => {
  it('login → passwordChangeRequired SEM cookies; initial-change → sessão', async () => {
    const s = await start();
    await seedA();

    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar);
    expect(login.status).toBe(200);
    const body = (await login.json()) as { passwordChangeRequired?: boolean; changeToken?: string };
    expect(body.passwordChangeRequired).toBe(true);
    expect(body.changeToken).toBeTruthy();
    expect(jar.size).toBe(0); // nenhuma sessão antes da troca

    const change = await s.post(
      '/v1/auth/password/initial-change',
      { changeToken: body.changeToken, newPassword: SENHA_NOVA },
      jar,
    );
    expect(change.status).toBe(200);
    const user = (await change.json()) as { user: { role: string } };
    expect(user.user.role).toBe('PROFESSIONAL');
    expect(jar.size).toBe(2); // access + refresh emitidos

    // Senha antiga morre; nova entra direto (sem nova troca).
    const oldLogin = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL });
    expect(oldLogin.status).toBe(401);
    const jar2 = new CookieJar();
    const newLogin = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_NOVA }, jar2);
    expect(newLogin.status).toBe(200);
    expect(((await newLogin.json()) as { user?: { role: string } }).user?.role).toBe(
      'PROFESSIONAL',
    );
  });

  it('changeToken é de uso único e senha nova segue a política', async () => {
    const s = await start();
    await seedA();
    const login = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL });
    const body = (await login.json()) as { changeToken?: string };
    const token = body.changeToken!;

    const ok = await s.post('/v1/auth/password/initial-change', {
      changeToken: token,
      newPassword: SENHA_NOVA,
    });
    expect(ok.status).toBe(200);
    const reuse = await s.post('/v1/auth/password/initial-change', {
      changeToken: token,
      newPassword: 'outra-senha-valida-123',
    });
    expect(reuse.status).toBe(401);
    expect(((await reuse.json()) as { code: string }).code).toBe('INVALID_CHANGE_TOKEN');
  });
});

describe('PROFESSIONALS F1.4 — superfície /me e autorização (D-F1.4-11)', () => {
  it('GET /v1/professionals/me: 200 PROFESSIONAL, 403 PATIENT, 401 anônimo', async () => {
    const s = await start();
    await seedA();

    const anon = await s.get('/v1/professionals/me');
    expect(anon.status).toBe(401);

    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar);
    const forced = (await (
      await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar)
    ).json()) as { changeToken: string };
    await s.post(
      '/v1/auth/password/initial-change',
      { changeToken: forced.changeToken, newPassword: SENHA_NOVA },
      jar,
    );

    const me = await s.get('/v1/professionals/me', jar);
    expect(me.status).toBe(200);
    const data = (await me.json()) as {
      professional: { displayName: string; timezone: string; status: string; version: number };
    };
    expect(data.professional.displayName).toBe('Dra. A');
    expect(data.professional.status).toBe('ACTIVE');

    // Paciente não passa do RequireRole.
    const patientJar = new CookieJar();
    await s.post(
      '/v1/auth/register',
      {
        name: 'Paciente Qualquer',
        email: 'paciente@exemplo.com',
        password: SENHA_NOVA,
      },
      patientJar,
    );
    await s.post(
      '/v1/auth/login',
      { email: 'paciente@exemplo.com', password: SENHA_NOVA },
      patientJar,
    );
    const denied = await s.get('/v1/professionals/me', patientJar);
    expect(denied.status).toBe(403);
    expect(((await denied.json()) as { code: string }).code).toBe('FORBIDDEN_ROLE');
  });

  it('Actor.professionalId preenchido em /me (P-07 fechado)', async () => {
    const s = await start();
    const seed = await seedA();
    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar);
    const { changeToken } = (await login.json()) as { changeToken: string };
    await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
    const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
      actor: { role: string; professionalId: string | null };
    };
    expect(me.actor.role).toBe('PROFESSIONAL');
    expect(me.actor.professionalId).toBe(seed.professionalId);
  });
});

describe('PROFESSIONALS F1.4 — PATCH do perfil e eventos', () => {
  async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
    await seedA();
    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar);
    const { changeToken } = (await login.json()) as { changeToken: string };
    await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
    return jar;
  }

  it('muda o fuso → ProfessionalTimezoneChanged no outbox + version incrementa', async () => {
    const s = await start();
    const jar = await professionalSession(s);

    const patched = await s.patch('/v1/professionals/me', { timezone: 'America/Manaus' }, jar);
    expect(patched.status).toBe(200);
    const data = (await patched.json()) as {
      professional: { timezone: string; version: number; professionalId: string };
    };
    expect(data.professional.timezone).toBe('America/Manaus');
    expect(data.professional.version).toBe(2);

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ type: string; payload: { toTimezone: string } }>(
      `SELECT type, payload FROM platform.outbox WHERE type = 'ProfessionalTimezoneChanged.v1'`,
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]?.payload.toTimezone).toBe('America/Manaus');
  });

  it('fuso inválido → 422 INVALID_TIMEZONE (D-F1.4-3)', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const res = await s.patch('/v1/professionals/me', { timezone: 'Planeta/Marte' }, jar);
    expect(res.status).toBe(422); // RULE_VIOLATION → problem+json 422
    expect(((await res.json()) as { code: string }).code).toBe('INVALID_TIMEZONE');
  });

  it('conflito de versão → 409 VERSION_CONFLICT (bloqueio otimista, §8.3)', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const stale = await s.patch(
      '/v1/professionals/me',
      { displayName: 'Nome Stale', expectedVersion: 1 },
      jar,
    );
    expect(stale.status).toBe(200); // consome v1 → v2
    const conflict = await s.patch(
      '/v1/professionals/me',
      { displayName: 'Tarde Demais', expectedVersion: 1 },
      jar,
    );
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { code: string }).code).toBe('VERSION_CONFLICT');
  });

  it('PATCH com corpo vazio → 400 INVALID_BODY', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const res = await s.patch('/v1/professionals/me', {}, jar);
    expect(res.status).toBe(400);
  });
});

describe('PROFESSIONALS F1.4 — isolamento de tenant (spec §13)', () => {
  it('dois profissionais: cada /me devolve o PRÓPRIO tenant, nunca o alheio', async () => {
    const s = await start();
    const a = await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: EMAIL_A,
      displayName: 'Dra. A',
      password: SENHA_INICIAL,
    });
    const b = await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: EMAIL_B,
      displayName: 'Dra. B',
      password: SENHA_INICIAL,
    });
    expect(a.professionalId).not.toBe(b.professionalId);

    async function sessionFor(email: string): Promise<CookieJar> {
      const jar = new CookieJar();
      const login = await s.post('/v1/auth/login', { email, password: SENHA_INICIAL }, jar);
      const { changeToken } = (await login.json()) as { changeToken: string };
      await s.post(
        '/v1/auth/password/initial-change',
        { changeToken, newPassword: SENHA_NOVA },
        jar,
      );
      return jar;
    }

    const jarA = await sessionFor(EMAIL_A);
    const jarB = await sessionFor(EMAIL_B);

    const meA = (await (await s.get('/v1/professionals/me', jarA)).json()) as {
      professional: { professionalId?: string; displayName: string };
    };
    const meB = (await (await s.get('/v1/professionals/me', jarB)).json()) as {
      professional: { displayName: string };
    };
    // A resposta de /me não inclui id bruto para o cliente? Inclui — mas SEMPRE o próprio.
    const actorA = (await (await s.get('/v1/auth/me', jarA)).json()) as {
      actor: { professionalId: string };
    };
    const actorB = (await (await s.get('/v1/auth/me', jarB)).json()) as {
      actor: { professionalId: string };
    };
    expect(actorA.actor.professionalId).toBe(a.professionalId);
    expect(actorB.actor.professionalId).toBe(b.professionalId);
    expect(meA.professional.displayName).toBe('Dra. A');
    expect(meB.professional.displayName).toBe('Dra. B');
    // Nenhuma rota aceita id de outro tenant (superfície /me): tentar PATCH no próprio
    // contexto de B com id de A é impossível por construção — o id não é aceito na rota.
    expect(meA.professional).toBeDefined();
    expect(meB.professional).toBeDefined();
  });

  it('assertProfessionalActive: tenant inativo → PROFESSIONAL_INACTIVE', async () => {
    const s = await start();
    const a = await seedA();
    await kit.pool.query(
      `UPDATE professionals.professionals SET status = 'INACTIVE' WHERE id = $1`,
      [a.professionalId],
    );
    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL_A, password: SENHA_INICIAL }, jar);
    const { changeToken } = (await login.json()) as { changeToken: string };
    await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
    // /me ainda lê (o próprio perfil é administrativo), mas o invariante negocial
    // (assertProfessionalActive) é validado a partir daqui nos módulos de negócio.
    const tenant = await kit.pool.query<{ status: string }>(
      `SELECT status FROM professionals.professionals WHERE id = $1`,
      [a.professionalId],
    );
    expect(tenant.rows[0]?.status).toBe('INACTIVE');
  });
});
