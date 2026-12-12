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
import { FixedClock } from '../modules/shared-kernel/public-api';
import { seedProfessional } from '../platform/cli/seed-run';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';
import { TOKENS } from '../modules/shared-kernel/public-api';

/**
 * F6.2 — privacy (M14, LGPD): consentimento versionado registrado no cadastro
 * (evento → handler), registro manual, EXPORT cobrindo TODOS os providers
 * (prova do "pronto quando" do M14) e ANONYMIZE preservando financeiro/
 * atendimento/audit. O guard bloqueia titular com sessão viva.
 */
const kit = createKit();
// eslint-disable-next-line no-restricted-syntax
const apiClock = new FixedClock(new Date());
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const SENHA_INICIAL = 'Trocar#Esta#Senha#2026';
const SENHA_NOVA = 'cavalo-rosa-quadro-lampada';
const EMAIL_PRO = 'psicologa-priv@serena.local';
const EMAIL_PAC = 'maria.priv@exemplo.com';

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

type S = Awaited<ReturnType<typeof start>>;

async function professionalSession(s: S, email = EMAIL_PRO) {
  await seedProfessional(process.env.TEST_DATABASE_URL!, {
    email,
    displayName: 'Dra. Priv',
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

async function patientSession(
  s: S,
  email = EMAIL_PAC,
  name = 'Maria Priv',
  consent = true,
  existingPro?: { jar: CookieJar; professionalId: string },
) {
  const pro = existingPro ?? (await professionalSession(s));
  // Linha offline pela psicóloga (sem user) — depois autocadastro + claim.
  await s.post('/v1/patients', { fullName: name, email }, pro.jar);
  await s.post('/v1/auth/register', { name, email, password: SENHA_NOVA });
  const jar = new CookieJar();
  await s.post('/v1/auth/login', { email, password: SENHA_NOVA }, jar);
  const claim = await s.post(
    '/v1/patients',
    {
      fullName: name,
      ...(consent ? { privacyConsent: { termsVersion: 1, privacyPolicyVersion: 1 } } : {}),
    },
    jar,
  );
  expect(claim.status).toBe(201);
  const body = (await claim.json()) as { patientId: string };
  return { ...pro, patientJar: jar, patientId: body.patientId };
}

async function putGridRules(s: S, jar: CookieJar) {
  const rules: Array<{ weekday: number; startMinute: number; endMinute: number }> = [];
  for (let wd = 0; wd <= 6; wd++) {
    rules.push({ weekday: wd, startMinute: 480, endMinute: 720 });
    rules.push({ weekday: wd, startMinute: 840, endMinute: 1080 });
  }
  const res = await s.put('/v1/availability/rules', { rules }, jar);
  expect(res.status).toBe(200);
}

function localDateInDays(days: number): string {
  const t = new Date(apiClock.now().getTime() + days * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(t);
}

async function firstFreeSlot(s: S, jar: CookieJar, daysAhead: number) {
  const date = localDateInDays(daysAhead);
  const res = await s.get(`/v1/availability/slots?date=${date}&durationMin=50`, jar);
  expect(res.status).toBe(200);
  const body = (await res.json()) as {
    slots: Array<{ time: string; start: string; available: boolean }>;
  };
  const free = body.slots.find((x) => x.available);
  if (!free) throw new Error(`sem slot livre em ${date}`);
  return free;
}

describe('PRIVACY F6.2 — consentimentos e direitos do titular (M14, LGPD)', () => {
  it('autocadastro com aceite registra os DOIS consentimentos via evento (idempotente)', async () => {
    const s = await start();
    const primeira = await patientSession(s);
    const { jar, patientId } = primeira;
    await s.dispatcher.dispatchBatch();

    const list = await s.get(`/v1/privacy/consents?patientId=${patientId}`, jar);
    expect(list.status).toBe(200);
    const { consents } = (await list.json()) as {
      consents: Array<{ document: string; version: number; origin: string }>;
    };
    expect(consents).toHaveLength(2);
    expect(consents.map((c) => c.document).sort()).toEqual(['privacy-policy', 'terms-of-use']);
    expect(consents.every((c) => c.origin === 'SELF_SIGNUP' && c.version === 1)).toBe(true);

    // Reentrega do evento (dispatcher de novo) não duplica (processed_events).
    await s.dispatcher.dispatchBatch();
    const again = await s.get(`/v1/privacy/consents?patientId=${patientId}`, jar);
    expect(((await again.json()) as { consents: unknown[] }).consents).toHaveLength(2);

    // Sem aceite (payload sem privacyConsent) não gera linhas — outro titular.
    const semAceite = await patientSession(
      s,
      'joao.sem.aceite@exemplo.com',
      'João Sem Aceite',
      false,
      primeira,
    );
    const vazio = await s.get(`/v1/privacy/consents?patientId=${semAceite.patientId}`, jar);
    expect(((await vazio.json()) as { consents: unknown[] }).consents).toHaveLength(0);
  });

  it('registro manual (papel) pela profissional; versões correntes em /documents', async () => {
    const s = await start();
    const { jar, patientId, patientJar } = await patientSession(s);
    await s.dispatcher.dispatchBatch();

    const docs = await s.get('/v1/privacy/documents', jar);
    expect(docs.status).toBe(200);
    expect(
      ((await docs.json()) as { documents: { termsVersion: number } }).documents.termsVersion,
    ).toBe(1);

    const manual = await s.post(
      '/v1/privacy/consents',
      { patientId, document: 'terms-of-use', version: 2, origin: 'ADMIN' },
      jar,
    );
    expect(manual.status).toBe(201);

    const list = await s.get(`/v1/privacy/consents?patientId=${patientId}`, jar);
    const { consents } = (await list.json()) as {
      consents: Array<{ document: string; version: number; origin: string }>;
    };
    expect(consents).toHaveLength(3);
    expect(consents.some((c) => c.version === 2 && c.origin === 'ADMIN')).toBe(true);

    // Paciente não pode registrar (PROFESSIONAL_ONLY) — anti-elevação.
    const asPatient = await s.post(
      '/v1/privacy/consents',
      { patientId, document: 'terms-of-use', version: 3 },
      patientJar,
    );
    expect(asPatient.status).toBe(403);
  });

  it('EXPORT cobre TODOS os módulos registrados (pronto-quando do M14) e persiste o resultado', async () => {
    const s = await start();
    const { jar, patientId, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    // Crédito + sessão para as seções terem conteúdo real.
    const adjust = await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 2, reason: 'Teste F6.2' },
      jar,
    );
    expect(adjust.status).toBe(201);
    const slot = await firstFreeSlot(s, jar, 3);
    const booking = await s.post(
      '/v1/appointments',
      { startsAt: slot.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'priv-book-1' },
    );
    expect(booking.status).toBe(201);
    await s.dispatcher.dispatchBatch();

    const exportReq = await s.post('/v1/privacy/requests', { patientId, kind: 'EXPORT' }, jar);
    expect(exportReq.status).toBe(201);
    const created = (await exportReq.json()) as {
      requestId: string;
      status: string;
      result: { sections: Record<string, unknown> };
    };
    expect(created.status).toBe('COMPLETED');

    // O mapa de providers — TODOS os módulos com dado pessoal comparecem.
    expect(Object.keys(created.result.sections).sort()).toEqual([
      'audit',
      'financial',
      'identity',
      'notifications',
      'patients',
      'scheduling',
    ]);
    const profile = created.result.sections['patients'] as {
      profiles: Array<{ fullName: string; email: string }>;
    };
    expect(profile.profiles[0]?.fullName).toBe('Maria Priv');
    expect(created.result.sections['identity']).toMatchObject({ email: EMAIL_PAC });

    // Lista + detalhe persistidos.
    const list = await s.get(`/v1/privacy/requests?patientId=${patientId}`, jar);
    const listed = (await list.json()) as {
      requests: Array<{ requestId: string; status: string }>;
    };
    expect(listed.requests[0]?.status).toBe('COMPLETED');
    const detail = await s.get(`/v1/privacy/requests/${created.requestId}`, jar);
    expect(detail.status).toBe(200);
    expect(
      ((await detail.json()) as { result: { sections: unknown } }).result.sections,
    ).toBeTruthy();
  });

  it('ANONYMIZE com sessão viva → 409; após fechar, anonimiza e preserva financeiro/audit', async () => {
    const s = await start();
    const { jar, patientId, patientJar } = await patientSession(s);
    await putGridRules(s, jar);
    await s.post(
      '/v1/credits/manual-adjust',
      { patientId, quantity: 2, reason: 'Teste F6.2' },
      jar,
    );
    const slot = await firstFreeSlot(s, jar, 3);
    const booking = await s.post(
      '/v1/appointments',
      { startsAt: slot.start, durationMin: 50 },
      patientJar,
      { 'idempotency-key': 'priv-book-2' },
    );
    expect(booking.status).toBe(201);
    const aptId = ((await booking.json()) as { appointment: { appointmentId: string } }).appointment
      .appointmentId;
    await s.dispatcher.dispatchBatch();

    // Sessão viva → conflito.
    const blocked = await s.post('/v1/privacy/requests', { patientId, kind: 'ANONYMIZE' }, jar);
    expect(blocked.status).toBe(409);
    expect(((await blocked.json()) as { code: string }).code).toBe('ANONYMIZE_CONFLICT');

    // Fecha a sessão e tenta de novo.
    const complete = await s.post(`/v1/appointments/${aptId}/complete`, {}, jar);
    expect(complete.status).toBe(200);
    await s.dispatcher.dispatchBatch();

    const before = await kit.pool.query<{ email: string; name: string }>(
      `SELECT email, name FROM identity.users WHERE id = (SELECT user_id FROM patients.patients WHERE id = $1)`,
      [patientId],
    );
    expect(before.rows[0]?.email).toBe(EMAIL_PAC);

    const anon = await s.post('/v1/privacy/requests', { patientId, kind: 'ANONYMIZE' }, jar);
    expect(anon.status).toBe(201);
    const { result } = (await anon.json()) as {
      result: { providers: Array<{ key: string; changed: number }> };
    };
    const byKey = Object.fromEntries(result.providers.map((p) => [p.key, p.changed]));
    expect(byKey['patients']).toBeGreaterThan(0);
    expect(byKey['identity']).toBeGreaterThanOrEqual(1);
    expect(byKey['notifications']).toBeGreaterThanOrEqual(1); // confirmação do book + desfecho
    expect(byKey['scheduling']).toBe(0);
    expect(byKey['financial']).toBe(0);
    expect(byKey['audit']).toBe(0);

    // Identificadores removidos; financeiro/audit INTACTOS; login antigo quebra.
    const after = await kit.pool.query<{
      full_name: string;
      email: string;
      phone: string | null;
      birth_date: string | null;
      cpf_enc: Buffer | null;
    }>(`SELECT full_name, email, phone, birth_date, cpf_enc FROM patients.patients WHERE id = $1`, [
      patientId,
    ]);
    expect(after.rows[0]).toMatchObject({
      full_name: 'Titular anonimizado',
      phone: null,
      birth_date: null,
      cpf_enc: null,
    });
    expect(String(after.rows[0]?.email)).toMatch(/^anon\..+@serena\.invalid$/);

    const user = await kit.pool.query<{ email: string; name: string }>(
      `SELECT email, name FROM identity.users WHERE id = (SELECT user_id FROM patients.patients WHERE id = $1)`,
      [patientId],
    );
    expect(user.rows[0]?.name).toBe('Titular anonimizado');
    expect(String(user.rows[0]?.email)).toMatch(/^anon\..+@serena\.invalid$/);

    // Notificações do titular: nenhuma sobrando (nem a do livro, nem a da profissional).
    const notifs = await kit.pool.query(
      `SELECT count(*)::int AS n FROM notifications.notifications WHERE payload->>'patientName' = 'Maria Priv' OR recipient = $1`,
      [EMAIL_PAC],
    );
    expect(notifs.rows[0]?.n).toBe(0);

    // Ledger financeiro preservado (lote + entradas continuam).
    const lots = await kit.pool.query(
      `SELECT count(*)::int AS n FROM credits.credit_lots WHERE patient_id = $1`,
      [patientId],
    );
    expect(lots.rows[0]?.n).toBeGreaterThan(0);
    const entries = await kit.pool.query(
      `SELECT count(*)::int AS n FROM credits.ledger_entries WHERE patient_id = $1`,
      [patientId],
    );
    expect(entries.rows[0]?.n).toBeGreaterThanOrEqual(2); // GRANT + CONSUME

    // Audit preservado (imutável) — inclusive a entrada da anonimização.
    const audit = await kit.pool.query(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE entity_id = $1 OR after::text LIKE $2`,
      [patientId, `%"${patientId}"%`],
    );
    expect(audit.rows[0]?.n).toBeGreaterThan(0);
    const anonAudit = await kit.pool.query(
      `SELECT count(*)::int AS n FROM audit.audit_log WHERE action = 'privacy.request.anonymized'`,
    );
    expect(anonAudit.rows[0]?.n).toBe(1);

    // Login com o e-mail antigo não existe mais.
    const oldLogin = await s.post('/v1/auth/login', { email: EMAIL_PAC, password: SENHA_NOVA });
    expect(oldLogin.status).toBe(401);
  });
});
