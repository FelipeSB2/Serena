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
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';
import type { SendDueNotifications } from '../modules/notifications/public-api';
import { SystemClock } from '../modules/shared-kernel/public-api';
import { base32Decode, totpAt } from '../modules/identity/domain/totp';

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
  appBaseUrl: 'http://front-teste.local',
  totpEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
  totpChallengeTtlMin: 5,
  totpIssuer: 'Serena',
  initialChangeTtlMin: 15,
  fieldEncKey: 'AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=',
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
  get size(): number {
    return this.cookies.size;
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

const SENHA = 'cavalo-rosa-quadro-lampada';
const SENHA_2 = 'esquilo-azul-comemora-nozes-secas';
const EMAIL = 'profissional-2fa@exemplo.com';

/** Relógio real (SystemClock é a única fonte sancionada fora de clock.ts). */
const clock = new SystemClock();

/** Código TOTP atual a partir do secret Base32 do setup. */
function codigoAtual(secretBase32: string): string {
  return totpAt(base32Decode(secretBase32), Math.floor(clock.now().getTime() / 1000), 6);
}

/** Login que devolve o challengeToken (etapa 1) — conta já com 2FA ativo. */
async function desafio(
  s: Awaited<ReturnType<typeof start>>,
  email = EMAIL,
  password = SENHA,
): Promise<string> {
  const login = await s.post('/v1/auth/login', { email, password });
  expect(login.status).toBe(200);
  const body = (await login.json()) as { challengeToken: string };
  return body.challengeToken;
}

/** Sessão autenticada via challenge TOTP (jar com cookies). */
async function sessaoVia2fa(s: Awaited<ReturnType<typeof start>>, secret: string) {
  const token = await desafio(s);
  const jar = new CookieJar();
  const challenge = await s.post(
    '/v1/auth/2fa/challenge',
    { challengeToken: token, code: codigoAtual(secret) },
    jar,
  );
  expect(challenge.status).toBe(200);
  return jar;
}

/** Cadastro + login + setup + activate. Devolve secret e codes de recuperação. */
async function enrol(s: Awaited<ReturnType<typeof start>>, email = EMAIL) {
  const reg = await s.post('/v1/auth/register', {
    name: 'Profissional 2FA',
    email,
    password: SENHA,
  });
  expect(reg.status).toBe(201);

  const loginJar = new CookieJar();
  const login = await s.post('/v1/auth/login', { email, password: SENHA }, loginJar);
  expect(login.status).toBe(200);

  const setup = await s.post('/v1/auth/2fa/setup', undefined, loginJar);
  expect(setup.status).toBe(200);
  const { secret, otpauthUrl } = (await setup.json()) as { secret: string; otpauthUrl: string };
  expect(secret).toMatch(/^[A-Z2-7]{32}$/);
  expect(otpauthUrl).toContain(`otpauth://totp/Serena%3A${encodeURIComponent(email)}`);

  const activate = await s.post('/v1/auth/2fa/activate', { code: codigoAtual(secret) }, loginJar);
  expect(activate.status).toBe(200);
  const { recoveryCodes } = (await activate.json()) as { recoveryCodes: string[] };
  expect(recoveryCodes).toHaveLength(10);

  return { secret, recoveryCodes, email };
}

describe('IDENTITY F1.3 — 2FA TOTP', () => {
  it('enrolment completo: activate emite 10 codes e /me expõe twoFactorEnabled', async () => {
    const s = await start();
    const { secret } = await enrol(s);

    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL, password: SENHA }, jar);
    expect(login.status).toBe(200);
    expect(jar.size).toBe(0); // 2FA ativo ⇒ login não emite cookies

    const me = (await (await s.get('/v1/auth/me', jar)).json()) as { user?: unknown };
    expect(me.user).toBeUndefined(); // sem cookies ⇒ /me não autentica

    // Sessão via challenge para conferir o flag em /me.
    const jar2 = await sessaoVia2fa(s, secret);
    const me2 = (await (await s.get('/v1/auth/me', jar2)).json()) as {
      user: { email: string; twoFactorEnabled: boolean };
    };
    expect(me2.user.email).toBe(EMAIL);
    expect(me2.user.twoFactorEnabled).toBe(true);
  });

  it('login com 2FA ativo devolve challengeToken e NENHUM cookie de sessão', async () => {
    const s = await start();
    await enrol(s);

    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL, password: SENHA }, jar);
    expect(login.status).toBe(200);
    const body = (await login.json()) as {
      twoFactorRequired?: boolean;
      challengeToken?: string;
      user?: unknown;
    };
    expect(body.twoFactorRequired).toBe(true);
    expect(body.challengeToken).toBeTruthy();
    expect(body.user).toBeUndefined();
    expect(jar.size).toBe(0);
  });

  it('challenge com código válido emite sessão (cookies) e autentica /me', async () => {
    const s = await start();
    const { secret } = await enrol(s);

    const jar = new CookieJar();
    const challenge = await s.post(
      '/v1/auth/2fa/challenge',
      { challengeToken: await desafio(s), code: codigoAtual(secret) },
      jar,
    );
    expect(challenge.status).toBe(200);
    const body = (await challenge.json()) as { user?: { email?: string } };
    expect(body.user?.email).toBe(EMAIL);
    expect(jar.size).toBe(2); // access + refresh

    const me = (await (await s.get('/v1/auth/me', jar)).json()) as {
      user: { email: string; twoFactorEnabled: boolean };
    };
    expect(me.user.email).toBe(EMAIL);
    expect(me.user.twoFactorEnabled).toBe(true);
  });

  it('challenge com código errado incrementa falhas; 5 erros trancam a conta', async () => {
    const s = await start();
    const { secret } = await enrol(s);

    const challengeToken = await desafio(s);
    for (let i = 0; i < 5; i++) {
      const res = await s.post('/v1/auth/2fa/challenge', {
        challengeToken,
        code: '000000',
      });
      expect(res.status).toBe(401);
      expect(((await res.json()) as { code: string }).code).toBe('TOTP_CODE_INVALID');
    }

    // 6ª tentativa (mesmo com código válido) → conta trancada.
    const locked = await s.post('/v1/auth/2fa/challenge', {
      challengeToken,
      code: codigoAtual(secret),
    });
    expect(locked.status).toBe(422);
    const problem = (await locked.json()) as { code: string; details?: { retryAfter?: string } };
    expect(problem.code).toBe('ACCOUNT_LOCKED');
    expect(problem.details?.retryAfter).toBeTruthy();

    // Login (etapa de senha) também respeita o bloqueio.
    const login2 = await s.post('/v1/auth/login', { email: EMAIL, password: SENHA });
    expect(login2.status).toBe(422);
  });

  it('challengeToken é de uso único e distingue expiração', async () => {
    const s = await start();
    const { secret } = await enrol(s);

    // Expiração: força expires_at no banco e valida código expirado.
    const token = await desafio(s);
    await kit.pool.query(
      `UPDATE identity.two_fa_challenges SET expires_at = now() - interval '1 minute'`,
    );
    const expired = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: token,
      code: codigoAtual(secret),
    });
    expect(expired.status).toBe(401);
    expect(((await expired.json()) as { code: string }).code).toBe('TOTP_CHALLENGE_EXPIRED');

    // Uso único: challenge válido consumido com sucesso não aceita repetição.
    const token2 = await desafio(s);
    const ok = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: token2,
      code: codigoAtual(secret),
    });
    expect(ok.status).toBe(200);
    const replay = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: token2,
      code: codigoAtual(secret),
    });
    expect(replay.status).toBe(401);
    expect(((await replay.json()) as { code: string }).code).toBe('TOTP_CHALLENGE_INVALID');

    // Token inexistente.
    const ghost = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: 'desafio-inexistente-0123456789abcdef',
      code: '123456',
    });
    expect(ghost.status).toBe(401);
    expect(((await ghost.json()) as { code: string }).code).toBe('TOTP_CHALLENGE_INVALID');
  });

  it('código de recuperação loga com sessão e é de uso único', async () => {
    const s = await start();
    const { recoveryCodes } = await enrol(s);

    const jar = new CookieJar();
    const viaCode = await s.post(
      '/v1/auth/2fa/challenge',
      { challengeToken: await desafio(s), code: recoveryCodes[0] },
      jar,
    );
    expect(viaCode.status).toBe(200);
    expect(jar.size).toBe(2);

    // Segunda tentativa com o MESMO código (novo challenge): já consumido.
    const reuse = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: await desafio(s),
      code: recoveryCodes[0],
    });
    expect(reuse.status).toBe(401);

    // Outro código do lote ainda funciona.
    const ok = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: await desafio(s),
      code: recoveryCodes[1],
    });
    expect(ok.status).toBe(200);
  });

  it('disable exige senha + código; depois o login volta ao fluxo de sessão direta', async () => {
    const s = await start();
    const { secret } = await enrol(s);
    const jar = await sessaoVia2fa(s, secret);

    // Senha errada → neutro (INVALID_CREDENTIALS), 2FA permanece.
    const wrongPw = await s.post(
      '/v1/auth/2fa/disable',
      { password: 'senha-errada-123', code: codigoAtual(secret) },
      jar,
    );
    expect(wrongPw.status).toBe(401);
    expect(((await wrongPw.json()) as { code: string }).code).toBe('INVALID_CREDENTIALS');

    // Código errado → TOTP_CODE_INVALID.
    const wrongCode = await s.post(
      '/v1/auth/2fa/disable',
      { password: SENHA, code: '999999' },
      jar,
    );
    expect(wrongCode.status).toBe(401);
    expect(((await wrongCode.json()) as { code: string }).code).toBe('TOTP_CODE_INVALID');

    // Correto → 204, tudo limpo.
    const ok = await s.post(
      '/v1/auth/2fa/disable',
      { password: SENHA, code: codigoAtual(secret) },
      jar,
    );
    expect(ok.status).toBe(204);

    const { rows: codes } = await kit.pool.query(
      `SELECT count(*)::int AS n FROM identity.two_fa_recovery_codes`,
    );
    expect(codes[0]!.n).toBe(0);
    const { rows: challenges } = await kit.pool.query(
      `SELECT count(*)::int AS n FROM identity.two_fa_challenges`,
    );
    expect(challenges[0]!.n).toBe(0);

    // Login volta ao fluxo direto (sem challenge) e /me desligado.
    const plainJar = new CookieJar();
    const plain = await s.post('/v1/auth/login', { email: EMAIL, password: SENHA }, plainJar);
    expect(plain.status).toBe(200);
    const body = (await plain.json()) as { user?: { id: string }; twoFactorRequired?: boolean };
    expect(body.user?.id).toBeTruthy();
    expect(body.twoFactorRequired).toBeUndefined();
    const me = (await (await s.get('/v1/auth/me', plainJar)).json()) as {
      user: { twoFactorEnabled: boolean };
    };
    expect(me.user.twoFactorEnabled).toBe(false);
  });

  it('reset de senha NÃO desativa o 2FA', async () => {
    const s = await start();
    await enrol(s);

    // Fluxo de recuperação completo: forgot → e-mail → reset.
    await s.post('/v1/auth/password/forgot', { email: EMAIL });
    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    const emailMsg = s.channel.sent.at(-1)!;
    expect(emailMsg.subject).toBeTruthy();
    const resetToken = /token=([^&\s]+)/.exec(emailMsg.text)![1]!;
    const reset = await s.post('/v1/auth/password/reset', {
      token: resetToken,
      newPassword: SENHA_2,
    });
    expect(reset.status).toBe(204);

    // Com a senha NOVA, o login ainda exige o segundo fator.
    const jar = new CookieJar();
    const login = await s.post('/v1/auth/login', { email: EMAIL, password: SENHA_2 }, jar);
    expect(login.status).toBe(200);
    const body = (await login.json()) as { twoFactorRequired?: boolean };
    expect(body.twoFactorRequired).toBe(true);
    expect(jar.size).toBe(0);
  });

  it('regenerar codes exige senha; antigos morrem e novos funcionam', async () => {
    const s = await start();
    const { secret, recoveryCodes: antigos } = await enrol(s);
    const jar = await sessaoVia2fa(s, secret);

    const regen = await s.post('/v1/auth/2fa/recovery-codes', { password: SENHA }, jar);
    expect(regen.status).toBe(200);
    const { recoveryCodes: novos } = (await regen.json()) as { recoveryCodes: string[] };
    expect(novos).toHaveLength(10);
    expect(novos).not.toContain(antigos[0]);

    // Antigos apagados do banco (replace, não acúmulo).
    const { rows: count } = await kit.pool.query(
      `SELECT count(*)::int AS n FROM identity.two_fa_recovery_codes`,
    );
    expect(count[0]!.n).toBe(10);

    const oldTry = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: await desafio(s),
      code: antigos[0],
    });
    expect(oldTry.status).toBe(401);
    const newOk = await s.post('/v1/auth/2fa/challenge', {
      challengeToken: await desafio(s),
      code: novos[0],
    });
    expect(newOk.status).toBe(200);
  });

  it('senha errada ao regenerar codes → INVALID_CREDENTIALS neutro', async () => {
    const s = await start();
    const { secret } = await enrol(s);
    const jar = await sessaoVia2fa(s, secret);

    const regen = await s.post(
      '/v1/auth/2fa/recovery-codes',
      { password: 'outra-senha-errada' },
      jar,
    );
    expect(regen.status).toBe(401);
    expect(((await regen.json()) as { code: string }).code).toBe('INVALID_CREDENTIALS');
  });

  it('setup com 2FA ativo → 422; activate sem setup pendente → erro próprio', async () => {
    const s = await start();
    const { secret } = await enrol(s);
    const jar = await sessaoVia2fa(s, secret);

    const setup = await s.post('/v1/auth/2fa/setup', undefined, jar);
    expect(setup.status).toBe(422);
    expect(((await setup.json()) as { code: string }).code).toBe('TOTP_ALREADY_ENABLED');

    // Conta nova sem setup: activate direto falha com TOTP_SETUP_MISSING.
    await s.post('/v1/auth/register', {
      name: 'Sem Setup',
      email: 'sem-setup@exemplo.com',
      password: SENHA,
    });
    const jar2 = new CookieJar();
    await s.post('/v1/auth/login', { email: 'sem-setup@exemplo.com', password: SENHA }, jar2);
    const activate = await s.post('/v1/auth/2fa/activate', { code: '123456' }, jar2);
    expect(activate.status).toBe(401);
    expect(((await activate.json()) as { code: string }).code).toBe('TOTP_SETUP_MISSING');
  });

  it('novo setup substitui o secret pendente (o anterior deixa de validar)', async () => {
    const s = await start();
    const reg = await s.post('/v1/auth/register', {
      name: 'Troca de Secret',
      email: 'troca-secret@exemplo.com',
      password: SENHA,
    });
    expect(reg.status).toBe(201);
    const jar = new CookieJar();
    await s.post('/v1/auth/login', { email: 'troca-secret@exemplo.com', password: SENHA }, jar);

    const setup1 = await s.post('/v1/auth/2fa/setup', undefined, jar);
    const { secret: secret1 } = (await setup1.json()) as { secret: string };
    const setup2 = await s.post('/v1/auth/2fa/setup', undefined, jar);
    const { secret: secret2 } = (await setup2.json()) as { secret: string };
    expect(secret1).not.toBe(secret2);

    // Código do secret ANTIGO não ativa mais.
    const oldCode = await s.post('/v1/auth/2fa/activate', { code: codigoAtual(secret1) }, jar);
    expect(oldCode.status).toBe(401);
    expect(((await oldCode.json()) as { code: string }).code).toBe('TOTP_CODE_INVALID');

    // Código do secret NOVO ativa.
    const newCode = await s.post('/v1/auth/2fa/activate', { code: codigoAtual(secret2) }, jar);
    expect(newCode.status).toBe(200);
  });
});
