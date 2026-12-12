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

/**
 * F1.5 — módulo `patients` (M03): cadastro por tenant, duplicidade, vazamento entre
 * tenants, claim de autocadastro, desativação preservando histórico e CPF cifrado
 * (§13.1). Plano: docs/plans/2026-12-10-fase1-patients.md
 */
const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-a@serena.local';
const CPF_VALIDO = '111.444.777-35';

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

/** Profissional A com senha inicial conhecida → sessão de psicóloga. */
async function professionalSession(s: Awaited<ReturnType<typeof start>>) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email: EMAIL_PRO,
    displayName: 'Dra. A',
    password: SENHA_INICIAL,
  });
  const jar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email: EMAIL_PRO, password: SENHA_INICIAL }, jar);
  const { changeToken } = (await login.json()) as { changeToken: string };
  await s.post('/v1/auth/password/initial-change', { changeToken, newPassword: SENHA_NOVA }, jar);
  return jar;
}

/** Paciente autocadastrado (conta + cadastro de paciente no tenant único). */
async function patientSession(
  s: Awaited<ReturnType<typeof start>>,
  email = 'paciente.b@exemplo.com',
) {
  await s.post('/v1/auth/register', {
    name: 'Paciente B',
    email,
    password: SENHA_NOVA,
  });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email, password: SENHA_NOVA }, jar);
  return jar;
}

describe('PATIENTS F1.5 — cadastro pela psicóloga (M03)', () => {
  it('POST /patients cria linha offline + evento sem PII no outbox', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const res = await s.post(
      '/v1/patients',
      {
        fullName: 'Maria da Silva',
        email: 'maria@exemplo.com',
        phone: '+55 11 91234-5678',
        cpf: CPF_VALIDO,
        birthDate: '1990-05-12',
      },
      jar,
    );
    expect(res.status).toBe(201);
    const body = (await res.json()) as {
      patientId: string;
      professionalId: string;
      cpfMasked: string | null;
    };
    expect(body.patientId).toBeTruthy();
    expect(body.cpfMasked).toBe('***.***.***-35');
    expect(body.professionalId).toBeTruthy();

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ type: string; payload: Record<string, unknown> }>(
      `SELECT type, payload FROM platform.outbox WHERE type = 'PatientRegistered.v1'`,
    );
    expect(events.rows).toHaveLength(1);
    expect(events.rows[0]!.payload.hasUser).toBe(false);
    // Sem PII no evento (D-F1.5-9).
    expect(JSON.stringify(events.rows[0]!.payload)).not.toContain('maria@exemplo.com');

    // CPF nunca em claro no banco (§13.1).
    const row = await kit.pool.query<{ cpf_blind: string | null }>(
      `SELECT cpf_blind FROM patients.patients WHERE id = $1`,
      [body.patientId],
    );
    expect(row.rows[0]!.cpf_blind).toHaveLength(64); // hmac sha256 hex
  });

  it('duplicidade por e-mail no MESMO tenant → 409 PATIENT_EMAIL_TAKEN', async () => {
    const s = await start();
    const jar = await professionalSession(s);
    const first = await s.post(
      '/v1/patients',
      { fullName: 'Maria da Silva', email: 'maria@exemplo.com' },
      jar,
    );
    expect(first.status).toBe(201);
    const second = await s.post(
      '/v1/patients',
      { fullName: 'Outra Maria', email: 'MARIA@exemplo.com' }, // case-insensitive
      jar,
    );
    expect(second.status).toBe(409);
    expect(((await second.json()) as { code: string }).code).toBe('PATIENT_EMAIL_TAKEN');
  });

  it('mesmo e-mail em outro tenant é permitido (D-09: Patient é POR profissional)', async () => {
    const s = await start();
    await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: EMAIL_PRO,
      displayName: 'Dra. A',
      password: SENHA_INICIAL,
    });
    // 2º tenant (B) — o único ativo continua sendo A? NÃO: dois ativos quebram o
    // autocadastro (D-F1.5-5), mas o cadastro PELA psicóloga usa o tenant do ator.
    await seedProfessional(process.env.TEST_DATABASE_URL!, {
      email: 'psicologa-b@serena.local',
      displayName: 'Dra. B',
      password: SENHA_INICIAL,
    });
    const jarA = new CookieJar();
    const loginA = await s.post(
      '/v1/auth/login',
      { email: EMAIL_PRO, password: SENHA_INICIAL },
      jarA,
    );
    const a = (await loginA.json()) as { changeToken: string };
    await s.post(
      '/v1/auth/password/initial-change',
      { changeToken: a.changeToken, newPassword: SENHA_NOVA },
      jarA,
    );
    const jarB = new CookieJar();
    const loginB = await s.post(
      '/v1/auth/login',
      { email: 'psicologa-b@serena.local', password: SENHA_INICIAL },
      jarB,
    );
    const b = (await loginB.json()) as { changeToken: string };
    await s.post(
      '/v1/auth/password/initial-change',
      { changeToken: b.changeToken, newPassword: SENHA_NOVA },
      jarB,
    );

    const rA = await s.post(
      '/v1/patients',
      { fullName: 'Maria Dupla', email: 'dupla@exemplo.com' },
      jarA,
    );
    expect(rA.status).toBe(201);
    const rB = await s.post(
      '/v1/patients',
      { fullName: 'Maria Dupla', email: 'dupla@exemplo.com' },
      jarB,
    );
    expect(rB.status).toBe(201);
    expect(((await rA.json()) as { patientId: string }).patientId).not.toBe(
      ((await rB.json()) as { patientId: string }).patientId,
    );
  });
});

describe('PATIENTS F1.5 — autocadastro e claim (D-F1.5-5/6)', () => {
  it('paciente cria conta → POST /patients → cadastro no único tenant ativo', async () => {
    const s = await start();
    await professionalSession(s); // garante o tenant A
    const jar = await patientSession(s);

    const res = await s.post('/v1/patients', { fullName: 'Paciente B Atualizado' }, jar);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { claimed: boolean; professionalId: string };
    expect(body.claimed).toBe(false);
    expect(body.professionalId).toBeTruthy();

    // /me do paciente devolve o cadastro; e-mail vem da CONTA (não do corpo).
    const me = await s.get('/v1/patients/me', jar);
    expect(me.status).toBe(200);
    const data = (await me.json()) as { patient: { email: string; userId: string | null } };
    expect(data.patient.email).toBe('paciente.b@exemplo.com');
    expect(data.patient.userId).not.toBeNull();
  });

  it('autocadastro adota linha offline criada pela psicóloga (claim)', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    // Psicóloga cadastra o paciente offline com o e-mail da futura conta.
    const created = await s.post(
      '/v1/patients',
      { fullName: 'Maria Offline', email: 'maria.claim@exemplo.com' },
      proJar,
    );
    expect(created.status).toBe(201);
    const offlineId = ((await created.json()) as { patientId: string }).patientId;

    // Paciente cria a conta com o mesmo e-mail e se autocadastra.
    await s.post('/v1/auth/register', {
      name: 'Maria Offline',
      email: 'maria.claim@exemplo.com',
      password: SENHA_NOVA,
    });
    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: 'maria.claim@exemplo.com', password: SENHA_NOVA }, jar);
    const res = await s.post('/v1/patients', { fullName: 'Maria Offline' }, jar);
    expect(res.status).toBe(201);
    const body = (await res.json()) as { claimed: boolean; patientId: string };
    expect(body.claimed).toBe(true);
    expect(body.patientId).toBe(offlineId);

    // Não houve duplicidade: 1 linha só, agora vinculada ao user.
    const row = await kit.pool.query<{ user_id: string | null }>(
      `SELECT user_id FROM patients.patients WHERE id = $1`,
      [offlineId],
    );
    expect(row.rows[0]!.user_id).not.toBeNull();
  });

  it('CPF inválido no autocadastro → 422 INVALID_CPF', async () => {
    const s = await start();
    await professionalSession(s);
    const jar = await patientSession(s);
    const res = await s.post(
      '/v1/patients',
      { fullName: 'Paciente B', cpf: '999.999.999-99' },
      jar,
    );
    expect(res.status).toBe(422);
    expect(((await res.json()) as { code: string }).code).toBe('INVALID_CPF');
  });
});

describe('PATIENTS F1.5 — vazamento de tenant e autorização (testes críticos do M03)', () => {
  it('paciente A não lê nem edita paciente B (404 neutro)', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const a = await s.post(
      '/v1/patients',
      { fullName: 'Paciente A', email: 'a@exemplo.com' },
      proJar,
    );
    const b = await s.post(
      '/v1/patients',
      { fullName: 'Paciente B', email: 'b@exemplo.com' },
      proJar,
    );
    const idA = ((await a.json()) as { patientId: string }).patientId;
    const idB = ((await b.json()) as { patientId: string }).patientId;

    // Conta A + vinculação ao cadastro A (claim direto não aplica: emails diferentes).
    // Para o teste: cria conta do paciente A com o MESMO e-mail e faz claim.
    await s.post('/v1/auth/register', {
      name: 'Paciente A',
      email: 'a@exemplo.com',
      password: SENHA_NOVA,
    });
    const jarA = new CookieJar();
    await s.post('/v1/auth/login', { email: 'a@exemplo.com', password: SENHA_NOVA }, jarA);
    const claimed = await s.post('/v1/patients', { fullName: 'Paciente A' }, jarA);
    expect(((await claimed.json()) as { claimed: boolean }).claimed).toBe(true);

    // Paciente A tenta ler/editar B → 404 neutro (não revela existência).
    const leakRead = await s.get(`/v1/patients/${idB}`, jarA);
    expect(leakRead.status).toBe(404);
    const leakPatch = await s.patch(`/v1/patients/${idB}`, { fullName: 'Hackeado' }, jarA);
    expect(leakPatch.status).toBe(404);
    // O próprio cadastro é acessível.
    const own = await s.get(`/v1/patients/${idA}`, jarA);
    expect(own.status).toBe(200);
  });

  it('psicóloga lista apenas os pacientes do PRÓPRIO tenant; sem sessão → 401', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    await s.post('/v1/patients', { fullName: 'Paciente Um', email: 'um@exemplo.com' }, proJar);
    await s.post('/v1/patients', { fullName: 'Paciente Dois', email: 'dois@exemplo.com' }, proJar);

    const anon = await s.get('/v1/patients');
    expect(anon.status).toBe(401);

    const list = await s.get('/v1/patients', proJar);
    expect(list.status).toBe(200);
    const data = (await list.json()) as { items: unknown[]; total: number };
    expect(data.total).toBe(2);
    expect(data.items).toHaveLength(2);

    // Busca por nome.
    const search = await s.get('/v1/patients?q=um', proJar);
    const filtered = (await search.json()) as { items: Array<{ fullName: string }> };
    expect(filtered.items).toHaveLength(1);
    expect(filtered.items[0]!.fullName).toBe('Paciente Um');

    // Paciente não pode listar (RequireRole).
    const jar = await patientSession(s);
    const denied = await s.get('/v1/patients', jar);
    expect(denied.status).toBe(403);
  });
});

describe('PATIENTS F1.5 — desativação preserva histórico (invariante do M03)', () => {
  it('desativa → INACTIVE sem apagar; reativa → ACTIVE com eventos', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const created = await s.post(
      '/v1/patients',
      { fullName: 'Maria Vai e Vem', email: 'vai@exemplo.com' },
      proJar,
    );
    const id = ((await created.json()) as { patientId: string }).patientId;

    const off = await s.post(`/v1/patients/${id}/deactivate`, {}, proJar);
    expect(off.status).toBe(200);
    expect(
      ((await off.json()) as { patient: { status: string; version: number } }).patient.status,
    ).toBe('INACTIVE');

    // Linha continua lá (sem exclusão física).
    const row = await kit.pool.query<{ status: string }>(
      `SELECT status FROM patients.patients WHERE id = $1`,
      [id],
    );
    expect(row.rows[0]!.status).toBe('INACTIVE');

    const on = await s.post(`/v1/patients/${id}/reactivate`, {}, proJar);
    expect(on.status).toBe(200);
    expect(((await on.json()) as { patient: { status: string } }).patient.status).toBe('ACTIVE');

    await kit.dispatcher.dispatchBatch();
    const events = await kit.pool.query<{ type: string }>(
      `SELECT type FROM platform.outbox WHERE type IN ('PatientDeactivated.v1','PatientReactivated.v1') ORDER BY type`,
    );
    expect(events.rows.map((e) => e.type)).toEqual([
      'PatientDeactivated.v1',
      'PatientReactivated.v1',
    ]);
  });

  it('desativação idempotente e com conflito de versão → 409', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const created = await s.post(
      '/v1/patients',
      { fullName: 'Maria Idem', email: 'idem@exemplo.com' },
      proJar,
    );
    const id = ((await created.json()) as { patientId: string }).patientId;

    const first = await s.post(`/v1/patients/${id}/deactivate`, { expectedVersion: 1 }, proJar);
    expect(first.status).toBe(200);
    // Repetir (agora v2, target igual) → idempotente.
    const repeat = await s.post(`/v1/patients/${id}/deactivate`, { expectedVersion: 2 }, proJar);
    expect(repeat.status).toBe(200);
    // Versão stale → 409.
    const stale = await s.post(`/v1/patients/${id}/reactivate`, { expectedVersion: 1 }, proJar);
    expect(stale.status).toBe(409);
    expect(((await stale.json()) as { code: string }).code).toBe('VERSION_CONFLICT');
  });
});

describe('PATIENTS F1.5 — edição do próprio cadastro', () => {
  it('paciente edita os próprios dados; telefone/nascimento/CPF opcionais limpam', async () => {
    const s = await start();
    const proJar = await professionalSession(s);
    const created = await s.post(
      '/v1/patients',
      {
        fullName: 'Paciente Editor',
        email: 'editor@exemplo.com',
        phone: '+55 11 90000-0000',
        birthDate: '1995-01-01',
      },
      proJar,
    );
    const id = ((await created.json()) as { patientId: string }).patientId;

    // Conta + claim do cadastro offline.
    await s.post('/v1/auth/register', {
      name: 'Paciente Editor',
      email: 'editor@exemplo.com',
      password: SENHA_NOVA,
    });
    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: 'editor@exemplo.com', password: SENHA_NOVA }, jar);
    await s.post('/v1/patients', { fullName: 'Paciente Editor' }, jar);

    const patched = await s.patch(
      `/v1/patients/${id}`,
      { fullName: 'Paciente Editor Novo', cpf: CPF_VALIDO, phone: null },
      jar,
    );
    expect(patched.status).toBe(200);
    const view = (await patched.json()) as {
      patient: {
        fullName: string;
        phone: string | null;
        cpfMasked: string | null;
        hasCpf: boolean;
      };
    };
    expect(view.patient.fullName).toBe('Paciente Editor Novo');
    expect(view.patient.phone).toBeNull();
    expect(view.patient.cpfMasked).toBe('***.***.***-35');
    expect(view.patient.hasCpf).toBe(true);
    // CPF completo nunca sai da API.
    expect(JSON.stringify(view.patient)).not.toContain('11144477735');
  });
});
