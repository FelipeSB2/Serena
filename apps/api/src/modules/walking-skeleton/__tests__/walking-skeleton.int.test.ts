import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../../../test/kit';
import { AppModule } from '../../../app.module';
import type { AppConfig } from '../../../platform/config/config';
import { configureApp } from '../../../platform/http/configure-app';
import { PLATFORM_TOKENS } from '../../../platform/platform.module';
import type { JobScheduler } from '../../../platform/jobs/job-scheduler';
import { InMemoryEmailChannel, NOTIFICATION_TOKENS } from '../../notifications/public-api';
import type { NotificationChannel, SendDueNotifications } from '../../notifications/public-api';
import type { OutboxDispatcher } from '../../shared-kernel/public-api';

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
    dispatcher: app.get<OutboxDispatcher>(PLATFORM_TOKENS.OUTBOX_DISPATCHER),
    sendDue: app.get<SendDueNotifications>(NOTIFICATION_TOKENS.SEND_DUE),
    scheduler: app.get<JobScheduler>(PLATFORM_TOKENS.JOB_SCHEDULER),
    post: (body: unknown, headers: Record<string, string> = {}) =>
      fetch(`${base}/v1/_skeleton/probes`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
  };
}

const count = async (table: string) =>
  Number((await kit.pool.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0].n);

describe('WALKING SKELETON — endpoint → módulo → DB → outbox → job → e-mail', () => {
  it('percorre a arquitetura inteira e entrega o e-mail de teste', async () => {
    const channel = new InMemoryEmailChannel();
    const s = await start(channel);

    const res = await s.post({ email: 'Paciente@Exemplo.com' });
    expect(res.status).toBe(201);
    const { probeId } = (await res.json()) as { probeId: string };

    expect(await count('skeleton.probes')).toBe(1); // módulo → DB
    expect(await count(`platform.outbox WHERE status = 'PENDING'`)).toBe(1); // → outbox
    expect(channel.sent).toHaveLength(0); // nada sai na transação do endpoint

    await s.dispatcher.dispatchBatch(); // job do outbox → consumidor enfileira a notificação
    expect(
      await count(`notifications.notifications WHERE dedupe_key = 'skeleton-probe:${probeId}'`),
    ).toBe(1);

    await s.sendDue.execute(); // job de envio → e-mail
    expect(channel.sent).toHaveLength(1);
    expect(channel.sent[0]).toMatchObject({
      to: 'paciente@exemplo.com',
      subject: 'PsicoManager — e-mail de teste',
    });

    await s.dispatcher.dispatchBatch();
    await s.sendDue.execute();
    expect(channel.sent).toHaveLength(1); // reprocessar nunca duplica
  });

  it('com os jobs ligados, o e-mail sai sozinho (scheduler real)', async () => {
    const channel = new InMemoryEmailChannel();
    const s = await start(channel, baseConfig({ jobsEnabled: true }));
    expect((await s.post({ email: 'a@exemplo.com' })).status).toBe(201);
    await expect.poll(() => channel.sent.length, { timeout: 5_000, interval: 25 }).toBe(1);
  });

  it('falha do provedor de e-mail NÃO afeta a operação principal e é reenviada depois', async () => {
    let healthy = false;
    const sent: string[] = [];
    const channel: NotificationChannel = {
      send: async (m) => {
        if (!healthy) throw new Error('provedor fora do ar');
        sent.push(m.to);
      },
    };
    const s = await start(channel);
    expect((await s.post({ email: 'a@exemplo.com' })).status).toBe(201); // operação concluída
    await s.dispatcher.dispatchBatch();
    expect((await s.sendDue.execute()).failed).toBe(1);
    expect(await count('skeleton.probes')).toBe(1); // dado de negócio intacto
    healthy = true;
    await kit.pool.query(
      `UPDATE notifications.notifications SET next_attempt_at = now() - interval '1 second'`,
    );
    expect((await s.sendDue.execute()).sent).toBe(1);
    expect(sent).toEqual(['a@exemplo.com']);
  });

  it('Idempotency-Key: repetir a requisição devolve o mesmo resultado sem duplicar', async () => {
    const s = await start(new InMemoryEmailChannel());
    const headers = { 'idempotency-key': 'chave-123' };
    const results = await Promise.all(
      Array.from({ length: 10 }, () => s.post({ email: 'a@exemplo.com' }, headers)),
    );
    const ids = new Set(
      await Promise.all(
        results.map(async (r) => ((await r.json()) as { probeId: string }).probeId),
      ),
    );
    expect(results.every((r) => r.status === 201)).toBe(true);
    expect(ids.size).toBe(1);
    expect(await count('skeleton.probes')).toBe(1);
    expect(await count('platform.outbox')).toBe(1);

    const conflict = await s.post({ email: 'outro@exemplo.com' }, headers);
    expect(conflict.status).toBe(409);
    expect(((await conflict.json()) as { code: string }).code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('erros saem como problem+json com código estável e request-id', async () => {
    const s = await start(new InMemoryEmailChannel());
    const bad = await s.post({ email: 'não-é-email' });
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

  it('desligamento gracioso encerra jobs e pool sem erro', async () => {
    const s = await start(new InMemoryEmailChannel(), baseConfig({ jobsEnabled: true }));
    await s.post({ email: 'a@exemplo.com' });
    await expect(app!.close()).resolves.toBeUndefined();
    app = undefined;
  });
});
