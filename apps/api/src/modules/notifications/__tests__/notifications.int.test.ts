import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../../../test/kit';
import { noopLogger } from '../../shared-kernel/public-api';
import type { NotificationChannel, OutgoingEmail } from '../application/ports';
import { EnqueueNotification } from '../application/enqueue-notification';
import { SendDueNotifications } from '../application/send-due-notifications';
import { PgNotificationRepository } from '../infrastructure/pg-notification-repository';
import { InMemoryEmailChannel } from '../infrastructure/email-channels';

const kit = createKit();
const repo = new PgNotificationRepository(kit.uow);
const enqueue = new EnqueueNotification(repo, kit.ids, kit.clock);

const sender = (channel: NotificationChannel) =>
  new SendDueNotifications(repo, channel, kit.uow, kit.clock, noopLogger, {
    maxAttempts: 3,
    baseDelayMs: 1_000,
    visibilityMs: 60_000,
  });

const queue = (over: Partial<Parameters<EnqueueNotification['execute']>[0]> = {}) =>
  enqueue.execute({
    recipient: 'paciente@exemplo.com',
    templateKey: 'skeleton.test-email',
    dedupeKey: 'k1',
    ...over,
  });

const rows = async () =>
  (
    await kit.pool.query<{ status: string; attempts: number; dedupe_key: string }>(
      `SELECT status, attempts, dedupe_key FROM notifications.notifications ORDER BY dedupe_key`,
    )
  ).rows;

beforeEach(async () => {
  await kit.reset();
  kit.clock.set('2026-12-09T12:00:00Z');
});
afterAll(() => kit.close());

describe('notifications', () => {
  it('dedupe_key: o mesmo evento reprocessado nunca gera segunda notificação', async () => {
    expect((await queue()).created).toBe(true);
    expect((await queue()).created).toBe(false);
    expect(await rows()).toHaveLength(1);
  });

  it('envia com conteúdo neutro e marca como SENT; reexecutar não reenvia', async () => {
    const channel = new InMemoryEmailChannel();
    await queue();
    expect(await sender(channel).execute()).toEqual({ sent: 1, failed: 0 });
    expect(channel.sent[0]).toMatchObject({
      to: 'paciente@exemplo.com',
      subject: 'PsicoManager — e-mail de teste',
    });
    expect(channel.sent[0]!.text).toMatch(/Nenhuma informação clínica/);
    expect(await sender(channel).execute()).toEqual({ sent: 0, failed: 0 });
    expect((await rows())[0]!.status).toBe('SENT');
  });

  it('lembrete futuro (send_at) só é enviado quando chega a hora', async () => {
    const channel = new InMemoryEmailChannel();
    await queue({ sendAt: new Date('2026-12-10T12:00:00Z') });
    expect((await sender(channel).execute()).sent).toBe(0);
    kit.clock.set('2026-12-10T12:00:01Z');
    expect((await sender(channel).execute()).sent).toBe(1);
  });

  it('falha do provedor: backoff exponencial, depois DEAD; nada é perdido nem duplicado', async () => {
    let calls = 0;
    const flaky: NotificationChannel = {
      send: async () => {
        calls += 1;
        throw new Error('provedor fora do ar');
      },
    };
    await queue();
    await sender(flaky).execute();
    expect((await rows())[0]).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect((await sender(flaky).execute()).failed).toBe(0); // em backoff
    kit.clock.advance(1_500);
    await sender(flaky).execute();
    kit.clock.advance(5_000);
    await sender(flaky).execute();
    expect(calls).toBe(3);
    expect((await rows())[0]).toMatchObject({ status: 'DEAD', attempts: 3 });
    kit.clock.advance(3_600_000);
    expect((await sender(flaky).execute()).failed).toBe(0); // DEAD não é reprocessado sozinho
  });

  it('recupera após a falha: a próxima tentativa envia normalmente', async () => {
    let fail = true;
    const sent: OutgoingEmail[] = [];
    const channel: NotificationChannel = {
      send: async (m) => {
        if (fail) throw new Error('timeout');
        sent.push(m);
      },
    };
    await queue();
    await sender(channel).execute();
    fail = false;
    kit.clock.advance(2_000);
    await sender(channel).execute();
    expect(sent).toHaveLength(1);
    expect((await rows())[0]!.status).toBe('SENT');
  });

  it('workers concorrentes: cada notificação é enviada exatamente uma vez (SKIP LOCKED)', async () => {
    const channel = new InMemoryEmailChannel();
    for (let i = 0; i < 25; i++) await queue({ dedupeKey: `k${i}` });
    await Promise.all(
      Array.from({ length: 5 }, () =>
        new SendDueNotifications(repo, channel, kit.uow, kit.clock, noopLogger, {
          batchSize: 25,
        }).execute(),
      ),
    );
    expect(channel.sent).toHaveLength(25);
    expect(new Set(channel.sent.map((m) => m.idempotencyKey)).size).toBe(25);
  });

  it('crash após reivindicar: a notificação reaparece após o visibility timeout', async () => {
    await queue();
    await kit.uow.run(() => repo.claimDue(kit.clock.now(), 10, 60_000)); // "worker" reivindica e morre
    const channel = new InMemoryEmailChannel();
    expect((await sender(channel).execute()).sent).toBe(0); // ainda invisível
    kit.clock.advance(61_000);
    expect((await sender(channel).execute()).sent).toBe(1);
  });
});
