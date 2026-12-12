import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../test/kit';
import { AppModule } from '../app.module';
import type { AppConfig } from '../platform/config/config';
import { configureApp } from '../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../platform/platform.module';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../modules/notifications/public-api';
import type { SendDueNotifications } from '../modules/notifications/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';

const kit = createKit();
afterAll(() => kit.close());
beforeEach(() => kit.reset());

const baseConfig = (over: Partial<AppConfig> = {}): AppConfig => ({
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
  ...over,
});

let app: INestApplication | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Frasco de cookies mínimo para acompanhar Set-Cookie entre requisições. */
class CookieJar {
  private readonly cookies = new Map<string, string>();
  capture(res: Response): void {
    for (const line of res.headers.getSetCookie()) {
      const pair = line.split(';')[0]!;
      const eq = pair.indexOf('=');
      this.cookies.set(pair.slice(0, eq).trim(), decodeURIComponent(pair.slice(eq + 1)));
    }
  }
  header(): Record<string, string> {
    if (this.cookies.size === 0) return {};
    return { cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ') };
  }
  get(name: string): string | undefined {
    return this.cookies.get(name);
  }
}

async function start() {
  const channel = new InMemoryEmailChannel();
  const moduleRef = await Test.createTestingModule({
    imports: [AppModule.forRoot(baseConfig())],
  })
    .overrideProvider(NOTIFICATION_TOKENS.CHANNEL)
    .useValue(channel)
    .compile();
  app = moduleRef.createNestApplication();
  configureApp(app);
  await app.listen(0);
  const base = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;
  return {
    base,
    channel,
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    sendDue: app.get<SendDueNotifications>(NOTIFICATION_TOKENS.SEND_DUE),
    async post(path: string, body: unknown, jar?: CookieJar, headers: Record<string, string> = {}) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(jar?.header() ?? {}), ...headers },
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
  };
}

const SENHA = 'cavalo-rosa-quadro-lampada';

async function registrar(s: Awaited<ReturnType<typeof start>>, email: string, senha = SENHA) {
  const res = await s.post('/v1/auth/register', { name: 'Paciente Teste', email, password: senha });
  expect(res.status).toBe(201);
  return (await res.json()) as { userId: string };
}

describe('IDENTITY — registro, login e sessões', () => {
  it('registro → login → me → refresh → logout → me 401', async () => {
    const s = await start();
    await registrar(s, 'Paciente@Exemplo.com');

    const jar = new CookieJar();
    const login = await s.post(
      '/v1/auth/login',
      { email: 'paciente@exemplo.com', password: SENHA },
      jar,
    );
    expect(login.status).toBe(200);
    expect(await login.json()).toMatchObject({
      user: { role: 'PATIENT', email: 'paciente@exemplo.com' },
    });

    // Cookies com os atributos de segurança (ADR-0005 §2).
    const [accessCookie] = login.headers
      .getSetCookie()
      .filter((c) => c.startsWith('serena_access='));
    expect(accessCookie).toContain('HttpOnly');
    // ADR-0005 §2 (revisão sessão 8): None+Secure sempre — cookies Lax não são
    // anexados em contexto third-party (preview embutido), derrubando a sessão.
    expect(accessCookie).toContain('SameSite=None');
    expect(accessCookie).toContain('Secure');

    const me = await s.get('/v1/auth/me', jar);
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as { actor: { userId: string; role: string } };
    expect(meBody.actor.role).toBe('PATIENT');

    // Refresh rotaciona os cookies.
    const oldAccess = jar.get('serena_access');
    const refreshed = await s.post('/v1/auth/refresh', {}, jar);
    expect(refreshed.status).toBe(200);
    expect(jar.get('serena_access')).toBeTruthy();
    expect(jar.get('serena_access')).not.toBe(oldAccess);

    const logout = await s.post('/v1/auth/logout', {}, jar);
    expect(logout.status).toBe(204);
    expect((await s.get('/v1/auth/me', jar)).status).toBe(401);
  });

  it('e-mail duplicado (case-insensitive) → 409; normalização no login', async () => {
    const s = await start();
    await registrar(s, 'Ana@Exemplo.com');
    const dup = await s.post('/v1/auth/register', {
      name: 'Outra Ana',
      email: 'ana@exemplo.com',
      password: SENHA,
    });
    expect(dup.status).toBe(409);
    expect(((await dup.json()) as { code: string }).code).toBe('EMAIL_ALREADY_REGISTERED');
  });

  it('senha fraca é barrada com WEAK_PASSWORD', async () => {
    const s = await start();
    const res = await s.post('/v1/auth/register', {
      name: 'Paciente Teste',
      email: 'fraca@exemplo.com',
      password: '123456789012',
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { code: string }).code).toBe('WEAK_PASSWORD');
  });

  it('login com senha errada → 401 INVALID_CREDENTIALS (mesmo código para e-mail inexistente)', async () => {
    const s = await start();
    await registrar(s, 'x@exemplo.com');
    const wrong = await s.post('/v1/auth/login', {
      email: 'x@exemplo.com',
      password: 'senha-errada-total',
    });
    expect(wrong.status).toBe(401);
    expect(((await wrong.json()) as { code: string }).code).toBe('INVALID_CREDENTIALS');

    const ghost = await s.post('/v1/auth/login', {
      email: 'nao-existe@exemplo.com',
      password: 'qualquer-coisa-aqui',
    });
    expect(ghost.status).toBe(401);
    expect(((await ghost.json()) as { code: string }).code).toBe('INVALID_CREDENTIALS');
  });

  it('bloqueio progressivo: 5 falhas ⇒ 6ª tentativa bloqueada mesmo com a senha correta', async () => {
    const s = await start();
    await registrar(s, 'lock@exemplo.com');
    for (let i = 0; i < 5; i++) {
      const r = await s.post('/v1/auth/login', {
        email: 'lock@exemplo.com',
        password: 'errada-mesmo-assim',
      });
      expect(r.status).toBe(401);
    }
    const blocked = await s.post('/v1/auth/login', { email: 'lock@exemplo.com', password: SENHA });
    expect(blocked.status).toBe(422);
    const body = (await blocked.json()) as { code: string; details: { retryAfter: string } };
    expect(body.code).toBe('ACCOUNT_LOCKED');
    // "Agora" pelo relógio do banco (a regra de lint proíbe Date.now() fora do Clock).
    const { rows: nowRows } = await kit.pool.query<{ now: Date }>(`SELECT now() AS now`);
    expect(new Date(body.details.retryAfter).getTime()).toBeGreaterThan(
      new Date(nowRows[0]!.now).getTime(),
    );
  });

  it('me sem cookie → 401', async () => {
    const s = await start();
    expect((await s.get('/v1/auth/me')).status).toBe(401);
  });
});

describe('IDENTITY — recuperação de senha (primeiro fluxo real de e-mail)', () => {
  async function forgotEDisparaEmail(s: Awaited<ReturnType<typeof start>>, email: string) {
    const res = await s.post('/v1/auth/password/forgot', { email });
    expect(res.status).toBe(202);
    await s.dispatcher.dispatchBatch(); // outbox → handler enfileira a notificação
    await s.sendDue.execute(); // job de envio → e-mail (canal de memória)
    // Desde a F1.2 o cadastro também dispara e-mail de verificação: filtra pelo de redefinição.
    const email_ = s.channel.sent.filter((m) => m.subject.includes('redefinição')).at(-1);
    const token = email_ ? /token=([^&\s]+)/.exec(email_.text)?.[1] : undefined;
    return { token };
  }

  it('conta existente: 202 + e-mail neutro com link; reset troca a senha e revoga sessões', async () => {
    const s = await start();
    await registrar(s, 'reset@exemplo.com');

    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: 'reset@exemplo.com', password: SENHA }, jar);
    expect((await s.get('/v1/auth/me', jar)).status).toBe(200); // sessão ativa antes do reset

    const { token } = await forgotEDisparaEmail(s, 'reset@exemplo.com');
    expect(token).toBeTruthy();
    const email = s.channel.sent.filter((m) => m.subject.includes('redefinição')).at(-1)!;
    expect(email.to).toBe('reset@exemplo.com');
    expect(email.subject).toContain('redefinição');
    expect(email.text).not.toContain('reset@exemplo.com'); // neutro: sem dados além do link

    const novaSenha = 'nova-sena-forte-321';
    const reset = await s.post('/v1/auth/password/reset', { token, newPassword: novaSenha });
    expect(reset.status).toBe(204);

    // Sessões antigas revogadas; nova senha autentica.
    expect((await s.get('/v1/auth/me', jar)).status).toBe(401);
    const relogin = await s.post(
      '/v1/auth/login',
      { email: 'reset@exemplo.com', password: novaSenha },
      new CookieJar(),
    );
    expect(relogin.status).toBe(200);
  });

  it('token é de uso único', async () => {
    const s = await start();
    await registrar(s, 'unico@exemplo.com');
    const { token } = await forgotEDisparaEmail(s, 'unico@exemplo.com');
    const first = await s.post('/v1/auth/password/reset', {
      token,
      newPassword: 'outra-senha-forte-99',
    });
    expect(first.status).toBe(204);
    const second = await s.post('/v1/auth/password/reset', {
      token,
      newPassword: 'mais-uma-senha-forte',
    });
    expect(second.status).toBe(401);
    expect(((await second.json()) as { code: string }).code).toBe('RESET_TOKEN_INVALID');
  });

  it('token expirado → RESET_TOKEN_EXPIRED', async () => {
    const s = await start();
    await registrar(s, 'expira@exemplo.com');
    const { token } = await forgotEDisparaEmail(s, 'expira@exemplo.com');
    await kit.pool.query(
      `UPDATE identity.password_reset_tokens SET expires_at = now() - interval '1 minute'`,
    );
    const res = await s.post('/v1/auth/password/reset', {
      token,
      newPassword: 'senha-tardia-forte-77',
    });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe('RESET_TOKEN_EXPIRED');
  });

  it('conta inexistente: 202 neutro e nenhuma notificação gerada', async () => {
    const s = await start();
    const res = await s.post('/v1/auth/password/forgot', { email: 'fantasma@exemplo.com' });
    expect(res.status).toBe(202);
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(s.channel.sent).toHaveLength(0);
    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.password_reset_tokens`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('cooldown de reenvio: segundo pedido em <2 min não gera novo e-mail', async () => {
    const s = await start();
    await registrar(s, 'cooldown@exemplo.com');
    const primeiro = await forgotEDisparaEmail(s, 'cooldown@exemplo.com');
    expect(primeiro.token).toBeTruthy();

    const res = await s.post('/v1/auth/password/forgot', { email: 'cooldown@exemplo.com' });
    expect(res.status).toBe(202); // neutro igual
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    const resets = s.channel.sent.filter((m) => m.subject.includes('redefinição'));
    expect(resets).toHaveLength(1); // sem novo e-mail de redefinição (o de verificação é outro fluxo)

    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.password_reset_tokens`,
    );
    expect(rows[0]!.n).toBe(1); // sem novo token
  });
});

describe('IDENTITY — troca de senha autenticada', () => {
  it('exige senha atual, troca e revoga apenas as OUTRAS sessões', async () => {
    const s = await start();
    await registrar(s, 'troca@exemplo.com');

    const jarA = new CookieJar();
    const jarB = new CookieJar();
    await s.post('/v1/auth/login', { email: 'troca@exemplo.com', password: SENHA }, jarA);
    await s.post('/v1/auth/login', { email: 'troca@exemplo.com', password: SENHA }, jarB);
    expect((await s.get('/v1/auth/me', jarB)).status).toBe(200); // sessão B ativa

    const nova = 'depois-da-troca-321';
    const wrong = await s.post(
      '/v1/auth/password/change',
      { currentPassword: 'errada-mesmo', newPassword: nova },
      jarA,
    );
    expect(wrong.status).toBe(401);

    const ok = await s.post(
      '/v1/auth/password/change',
      { currentPassword: SENHA, newPassword: nova },
      jarA,
    );
    expect(ok.status).toBe(204);
    expect((await s.get('/v1/auth/me', jarA)).status).toBe(200); // sessão atual permanece
    expect((await s.get('/v1/auth/me', jarB)).status).toBe(401); // a outra foi revogada

    const relogin = await s.post(
      '/v1/auth/login',
      { email: 'troca@exemplo.com', password: nova },
      new CookieJar(),
    );
    expect(relogin.status).toBe(200);
  });
});

describe('IDENTITY — eventos de domínio', () => {
  it('registro publica UserRegistered.v1 sem PII no payload', async () => {
    const s = await start();
    const { userId } = await registrar(s, 'evento@exemplo.com');
    const { rows } = await kit.pool.query<{ type: string; payload: unknown }>(
      `SELECT type, payload FROM platform.outbox WHERE type = 'UserRegistered.v1'`,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.payload).toEqual({ userId }); // sem e-mail/nome no outbox
  });
});
