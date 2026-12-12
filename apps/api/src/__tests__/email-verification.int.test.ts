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
    async post(path: string, body: unknown, jar?: CookieJar) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(jar?.header() ?? {}),
        },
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
const EMAIL = 'novo-paciente@exemplo.com';

/** Cadastra + processa outbox/job → devolve o token de verificação do e-mail enviado. */
async function cadastrarEToken(s: Awaited<ReturnType<typeof start>>, email = EMAIL) {
  const res = await s.post('/v1/auth/register', {
    name: 'Paciente Teste',
    email,
    password: SENHA,
  });
  expect(res.status).toBe(201);
  await s.dispatcher.dispatchBatch();
  await s.sendDue.execute();
  const email_ = s.channel.sent.at(-1);
  const token = email_ ? /token=([^&\s]+)/.exec(email_.text)?.[1] : undefined;
  return { token };
}

describe('IDENTITY F1.2 — verificação de e-mail', () => {
  it('cadastro dispara e-mail de verificação neutro com link; /me inicia não verificado', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    expect(token).toBeTruthy();

    const email = s.channel.sent.at(-1)!;
    expect(email.to).toBe(EMAIL);
    expect(email.subject).toContain('confirme');
    expect(email.text).toContain('http://front-teste.local/verificar-email?token=');
    expect(email.text).not.toContain(EMAIL); // neutro: sem dados além do link

    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: EMAIL, password: SENHA }, jar);
    const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
      user: { emailVerifiedAt: string | null };
    };
    expect(me.user.emailVerifiedAt).toBeNull();
  });

  it('verificação válida → 204 e /me com emailVerifiedAt preenchido', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);

    const verify = await s.post('/v1/auth/email/verify', { token });
    expect(verify.status).toBe(204);

    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: EMAIL, password: SENHA }, jar);
    const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
      user: { emailVerifiedAt: string | null };
    };
    expect(me.user.emailVerifiedAt).not.toBeNull();
    expect(new Date(me.user.emailVerifiedAt!).toString()).not.toBe('Invalid Date');
  });

  it('token de verificação é de uso único', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    const first = await s.post('/v1/auth/email/verify', { token });
    expect(first.status).toBe(204);
    const second = await s.post('/v1/auth/email/verify', { token });
    expect(second.status).toBe(401);
    expect(((await second.json()) as { code: string }).code).toBe('EMAIL_VERIFY_TOKEN_INVALID');
  });

  it('token expirado → EMAIL_VERIFY_TOKEN_EXPIRED', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    await kit.pool.query(
      `UPDATE identity.email_verification_tokens SET expires_at = now() - interval '1 minute'`,
    );
    const res = await s.post('/v1/auth/email/verify', { token });
    expect(res.status).toBe(401);
    expect(((await res.json()) as { code: string }).code).toBe('EMAIL_VERIFY_TOKEN_EXPIRED');
  });

  it('reenvio para e-mail inexistente: 202 neutro, zero tokens e notificações', async () => {
    const s = await start();
    const res = await s.post('/v1/auth/email/verify/resend', { email: 'fantasma@exemplo.com' });
    expect(res.status).toBe(202);
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(s.channel.sent).toHaveLength(0);
    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.email_verification_tokens`,
    );
    expect(rows[0]!.n).toBe(0);
  });

  it('cooldown de reenvio: pedido imediato ao cadastro não gera novo token/e-mail', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    expect(token).toBeTruthy();

    const res = await s.post('/v1/auth/email/verify/resend', { email: EMAIL });
    expect(res.status).toBe(202); // neutro igual
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(s.channel.sent).toHaveLength(1); // sem novo e-mail

    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.email_verification_tokens`,
    );
    expect(rows[0]!.n).toBe(1); // sem novo token
  });

  it('cooldown vencido: reenvio cria novo token e novo e-mail', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    expect(token).toBeTruthy();
    // Retroage o token aberto para além do cooldown (2 min).
    await kit.pool.query(
      `UPDATE identity.email_verification_tokens SET created_at = now() - interval '3 minutes'`,
    );

    const res = await s.post('/v1/auth/email/verify/resend', { email: EMAIL });
    expect(res.status).toBe(202);
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(s.channel.sent).toHaveLength(2); // e-mail novo

    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.email_verification_tokens`,
    );
    expect(rows[0]!.n).toBe(2); // token novo

    const novoToken = /token=([^&\s]+)/.exec(s.channel.sent.at(-1)!.text)?.[1];
    expect(novoToken).toBeTruthy();
    expect(novoToken).not.toBe(token); // token rotacionado
    const verify = await s.post('/v1/auth/email/verify', { token: novoToken });
    expect(verify.status).toBe(204);
  });

  it('reenvio para conta já verificada: 202 neutro, sem novo token/e-mail', async () => {
    const s = await start();
    const { token } = await cadastrarEToken(s);
    const verify = await s.post('/v1/auth/email/verify', { token });
    expect(verify.status).toBe(204);

    const res = await s.post('/v1/auth/email/verify/resend', { email: EMAIL });
    expect(res.status).toBe(202);
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(s.channel.sent).toHaveLength(1); // só o e-mail do cadastro

    const { rows } = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.email_verification_tokens`,
    );
    expect(rows[0]!.n).toBe(1);
  });

  it('evento EmailVerificationRequested.v1 sem PII no payload', async () => {
    const s = await start();
    await cadastrarEToken(s);
    const { rows } = await kit.pool.query<{ payload: unknown }>(
      `SELECT payload FROM platform.outbox WHERE type = 'EmailVerificationRequested.v1'`,
    );
    expect(rows).toHaveLength(1);
    const payload = rows[0]!.payload as { userId: string; verificationToken: string };
    expect(typeof payload.userId).toBe('string');
    expect(typeof payload.verificationToken).toBe('string');
    expect(JSON.stringify(payload)).not.toContain(EMAIL); // sem PII
  });
});
