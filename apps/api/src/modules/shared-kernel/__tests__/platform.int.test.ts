import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { createKit } from '../../../../test/kit';
import { discoverMigrations, migrate } from '../public-api';

const kit = createKit();
const { uow, outbox, events, registry, dispatcher, idempotency, clock } = kit;

beforeEach(async () => {
  await kit.reset();
  clock.set('2026-12-09T12:00:00Z');
});
afterAll(() => kit.close());

const outboxStatuses = async () =>
  (
    await kit.pool.query<{ type: string; status: string; attempts: number }>(
      `SELECT type, status, attempts FROM platform.outbox ORDER BY id`,
    )
  ).rows;

describe('TransactionManager', () => {
  it('confirma tudo ou nada: erro ⇒ rollback das escritas feitas na transação', async () => {
    await expect(
      uow.run(async () => {
        await uow.query(
          `INSERT INTO platform.idempotency_keys (scope, key, request_hash, created_at) VALUES ('t','k','h',now())`,
        );
        throw new Error('boom');
      }),
    ).rejects.toThrow('boom');
    const { rows } = await kit.pool.query(`SELECT 1 FROM platform.idempotency_keys`);
    expect(rows).toHaveLength(0);
  });

  it('chamadas aninhadas participam da MESMA transação', async () => {
    await expect(
      uow.run(async () => {
        await uow.run(async () => {
          await uow.query(
            `INSERT INTO platform.idempotency_keys (scope, key, request_hash, created_at) VALUES ('t','k','h',now())`,
          );
        });
        expect(uow.isActive()).toBe(true);
        throw new Error('depois do aninhado');
      }),
    ).rejects.toThrow();
    expect((await kit.pool.query(`SELECT 1 FROM platform.idempotency_keys`)).rows).toHaveLength(0);
  });

  it('propaga o tenant para o Postgres (base do RLS)', async () => {
    const tenant = kit.ids.next();
    const seen = await uow.run(
      async () =>
        (await uow.query<{ v: string }>(`SELECT current_setting('app.professional_id') AS v`))
          .rows[0]!.v,
      { tenantId: tenant },
    );
    expect(seen).toBe(tenant);
  });

  it('não vaza conexões: 200 transações sequenciais com pool limitado funcionam', async () => {
    for (let i = 0; i < 200; i++) await uow.run(async () => uow.query('SELECT 1'));
  });
});

describe('Outbox transacional', () => {
  it('o evento só existe se a transação confirmar', async () => {
    await expect(
      uow.run(async () => {
        await outbox.publish([events.create('Teste.v1', { n: 1 })]);
        throw new Error('rollback');
      }),
    ).rejects.toThrow();
    expect(await outboxStatuses()).toHaveLength(0);

    await uow.run(async () => outbox.publish([events.create('Teste.v1', { n: 2 })]));
    expect(await outboxStatuses()).toEqual([{ type: 'Teste.v1', status: 'PENDING', attempts: 0 }]);
  });

  it('recusa publicar fora de transação', async () => {
    await expect(outbox.publish([events.create('Teste.v1', {})])).rejects.toThrow(
      /transação ativa/,
    );
  });
});

describe('OutboxDispatcher', () => {
  it('entrega ao consumidor e marca como PUBLISHED; reprocessar não duplica o efeito', async () => {
    const received: unknown[] = [];
    registry.register('Teste.v1', 'coletor', async (e) => void received.push(e.payload));
    await uow.run(async () => outbox.publish([events.create('Teste.v1', { n: 1 })]));

    expect(await dispatcher.dispatchBatch()).toBe(1);
    expect(received).toEqual([{ n: 1 }]);
    expect((await outboxStatuses())[0]!.status).toBe('PUBLISHED');

    // força reentrega: mesmo evento volta a PENDING, mas o consumidor já o processou
    await kit.pool.query(`UPDATE platform.outbox SET status='PENDING', published_at=NULL`);
    await dispatcher.dispatchBatch();
    expect(received).toHaveLength(1);
  });

  it('dispatchers concorrentes (SKIP LOCKED): cada evento é processado exatamente uma vez', async () => {
    let count = 0;
    registry.register('Teste.v1', 'contador', async () => void (count += 1));
    await uow.run(async () =>
      outbox.publish(Array.from({ length: 30 }, (_, i) => events.create('Teste.v1', { i }))),
    );
    await Promise.all(Array.from({ length: 6 }, () => dispatcher.dispatchBatch(100)));
    expect(count).toBe(30);
    expect((await outboxStatuses()).every((r) => r.status === 'PUBLISHED')).toBe(true);
  });

  it('falha do consumidor desfaz os efeitos do evento, aplica backoff e termina em DEAD', async () => {
    let calls = 0;
    registry.register('Teste.v1', 'quebrado', async () => {
      calls += 1;
      await uow.query(
        `INSERT INTO platform.idempotency_keys (scope, key, request_hash, created_at) VALUES ('efeito','k','h',now())`,
      );
      throw new Error('consumidor falhou');
    });
    await uow.run(async () => outbox.publish([events.create('Teste.v1', {})]));

    await dispatcher.dispatchBatch();
    expect(calls).toBe(1);
    expect((await outboxStatuses())[0]).toMatchObject({ status: 'PENDING', attempts: 1 });
    expect((await kit.pool.query(`SELECT 1 FROM platform.idempotency_keys`)).rows).toHaveLength(0); // efeito revertido

    expect(await dispatcher.dispatchBatch()).toBe(0); // ainda em backoff
    clock.advance(1_500);
    await dispatcher.dispatchBatch(); // tentativa 2
    clock.advance(10_000);
    await dispatcher.dispatchBatch(); // tentativa 3 ⇒ DEAD (maxAttempts = 3)
    expect(calls).toBe(3);
    expect((await outboxStatuses())[0]).toMatchObject({ status: 'DEAD', attempts: 3 });
    clock.advance(3_600_000);
    expect(await dispatcher.dispatchBatch()).toBe(0); // DEAD não é reprocessado sozinho
  });

  it('um evento com falha não bloqueia os demais', async () => {
    const ok: string[] = [];
    registry.register('Ruim.v1', 'ruim', async () => {
      throw new Error('x');
    });
    registry.register('Bom.v1', 'bom', async (e) => void ok.push(e.id));
    await uow.run(async () =>
      outbox.publish([events.create('Ruim.v1', {}), events.create('Bom.v1', {})]),
    );
    await dispatcher.dispatchBatch();
    expect(ok).toHaveLength(1);
  });
});

describe('IdempotencyService', () => {
  const params = { scope: 'POST /x', key: 'abc', requestHash: 'h1' };

  it('20 chamadas simultâneas com a mesma chave executam o comando UMA vez e devolvem a mesma resposta', async () => {
    let executions = 0;
    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        idempotency.execute(params, async () => {
          executions += 1;
          await new Promise((r) => setTimeout(r, 30));
          return { id: 'resultado-unico' };
        }),
      ),
    );
    expect(executions).toBe(1);
    expect(new Set(results.map((r) => r.result.id)).size).toBe(1);
    expect(results.filter((r) => !r.replayed)).toHaveLength(1);
  });

  it('mesma chave com conteúdo diferente ⇒ IDEMPOTENCY_KEY_REUSED', async () => {
    await idempotency.execute(params, async () => 1);
    await expect(
      idempotency.execute({ ...params, requestHash: 'outro' }, async () => 2),
    ).rejects.toMatchObject({
      code: 'IDEMPOTENCY_KEY_REUSED',
    });
  });

  it('se o comando falha, a chave é liberada e a repetição executa de novo', async () => {
    await expect(
      idempotency.execute(params, async () => Promise.reject(new Error('falhou'))),
    ).rejects.toThrow();
    const again = await idempotency.execute(params, async () => 'ok');
    expect(again).toEqual({ result: 'ok', replayed: false });
  });
});

describe('Migrator', () => {
  it('descobre migrações em ordem global e rejeita prefixos duplicados', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mig-'));
    for (const [mod, file] of [
      ['a', '0002_a.sql'],
      ['b', '0001_b.sql'],
      ['c', '0002_c.sql'],
    ] as const) {
      await mkdir(path.join(root, mod, 'infrastructure', 'migrations'), { recursive: true });
      await writeFile(path.join(root, mod, 'infrastructure', 'migrations', file), 'SELECT 1;');
    }
    await expect(discoverMigrations(root)).rejects.toThrow(/duplicado/);
  });

  it('migração já aplicada é imutável (checksum) e reexecutar é no-op', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'mig-'));
    const dir = path.join(root, 'tmpmod', 'infrastructure', 'migrations');
    await mkdir(dir, { recursive: true });
    const file = path.join(dir, '9001_tmp_check.sql');
    await writeFile(file, 'CREATE SCHEMA IF NOT EXISTS tmp_check;');

    try {
      expect((await migrate(kit.pool, root)).applied).toEqual(['9001_tmp_check']);
      expect((await migrate(kit.pool, root)).applied).toEqual([]);
      await writeFile(file, 'CREATE SCHEMA IF NOT EXISTS tmp_check_alterado;');
      await expect(migrate(kit.pool, root)).rejects.toThrow(/alterada após aplicada/);
    } finally {
      await kit.pool.query(`DELETE FROM platform.schema_migrations WHERE id = '9001_tmp_check'`);
      await kit.pool.query(`DROP SCHEMA IF EXISTS tmp_check CASCADE`);
    }
  });
});
