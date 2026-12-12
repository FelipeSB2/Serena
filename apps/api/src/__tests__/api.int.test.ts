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
import type {
  NotificationChannel,
  SendDueNotifications,
} from '../modules/notifications/public-api';
import type { OutboxDispatcher } from '../modules/shared-kernel/public-api';

/**
 * Testes do composition root (substituem o walking-skeleton, removido na F1.1):
 * validam o caminho transversal completo — HTTP → módulo → DB → outbox → job → e-mail —
 * agora sobre o fluxo REAL de recuperação de senha (identity + notifications).
 */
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

async function start(channel: NotificationChannel, config = baseConfig()) {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config)] })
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
    post: (path: string, body: unknown) =>
      fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}

const SENHA = 'cavalo-rosa-quadro-lampada';

async function criarContaEDispararReset(s: Awaited<ReturnType<typeof start>>) {
  const reg = await s.post('/v1/auth/register', {
    name: 'Paciente Teste',
    email: 'paciente@exemplo.com',
    password: SENHA,
  });
  expect(reg.status).toBe(201);
  const forgot = await s.post('/v1/auth/password/forgot', { email: 'paciente@exemplo.com' });
  expect(forgot.status).toBe(202);
}

describe('COMPOSITION ROOT — HTTP → identity → DB → outbox → job → e-mail real', () => {
  it('percorre a arquitetura inteira e entrega o e-mail de redefinição', async () => {
    const channel = new InMemoryEmailChannel();
    const s = await start(channel);
    await criarContaEDispararReset(s);

    expect(channel.sent).toHaveLength(0); // nada sai na transação do endpoint
    await s.dispatcher.dispatchBatch(); // outbox → handler enfileira a notificação
    await s.sendDue.execute(); // job de envio → e-mail
    // F1.2: cadastro dispara verificação + forgot dispara redefinição (2 e-mails).
    expect(channel.sent).toHaveLength(2);
    expect(channel.sent).toContainEqual(
      expect.objectContaining({
        to: 'paciente@exemplo.com',
        subject: 'Serena — confirme seu e-mail',
      }),
    );
    const reset = channel.sent.find((m) => m.subject.includes('redefinição'))!;
    expect(reset.to).toBe('paciente@exemplo.com');
    expect(reset.text).toContain('http://front-teste.local/redefinir-senha?token=');

    await s.dispatcher.dispatchBatch(); // reprocessar nunca duplica
    await s.sendDue.execute();
    expect(channel.sent).toHaveLength(2);
  });

  it('com os jobs ligados, o e-mail sai sozinho (scheduler real)', async () => {
    const channel = new InMemoryEmailChannel();
    const s = await start(channel, baseConfig({ jobsEnabled: true }));
    await criarContaEDispararReset(s);
    await expect.poll(() => channel.sent.length, { timeout: 5_000, interval: 25 }).toBe(2);
  });

  it('falha do provedor de e-mail NÃO afeta a operação principal e é reenviada depois', async () => {
    let healthy = false;
    const channel: NotificationChannel = {
      send: async () => {
        if (!healthy) throw new Error('provedor fora do ar');
      },
    };
    const s = await start(channel);
    await criarContaEDispararReset(s);

    await s.dispatcher.dispatchBatch();
    expect((await s.sendDue.execute()).failed).toBe(2);

    const users = await kit.pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM identity.users`,
    );
    expect(users.rows[0]!.n).toBe(1); // dado de negócio intacto

    healthy = true;
    await kit.pool.query(
      `UPDATE notifications.notifications SET next_attempt_at = now() - interval '1 second'`,
    );
    expect((await s.sendDue.execute()).sent).toBe(2);
  });

  it('erros saem como problem+json com código estável e request-id', async () => {
    const s = await start(new InMemoryEmailChannel());
    const bad = await s.post('/v1/auth/login', { email: 'não-é-email', password: 'x'.repeat(15) });
    expect(bad.status).toBe(400);
    expect(bad.headers.get('content-type')).toContain('application/problem+json');
    expect(bad.headers.get('x-request-id')).toBeTruthy();
    expect(await bad.json()).toMatchObject({ code: 'INVALID_BODY', status: 400 });

    const missing = await fetch(`${s.base}/nao-existe`);
    expect(missing.status).toBe(404);
    expect(((await missing.json()) as { code: string }).code).toBe('NOT_FOUND');
  });

  it('health checks', async () => {
    const s = await start(new InMemoryEmailChannel());
    expect(await (await fetch(`${s.base}/healthz`)).json()).toEqual({ status: 'ok' });
    expect(await (await fetch(`${s.base}/readyz`)).json()).toEqual({ status: 'ready' });
  });

  it('índice legível em GET / responde 200 com HTML (raiz da API, p/ health checks HTTP simples)', async () => {
    const s = await start(new InMemoryEmailChannel());
    const res = await fetch(`${s.base}/`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/html');
    const body = await res.text();
    expect(body).toContain('Serena API');
    expect(body).toContain('/v1/auth/register');
  });

  it('desligamento gracioso encerra jobs e pool sem erro', async () => {
    const s = await start(new InMemoryEmailChannel(), baseConfig({ jobsEnabled: true }));
    await criarContaEDispararReset(s);
    await expect(app!.close()).resolves.toBeUndefined();
    app = undefined;
  });
});
