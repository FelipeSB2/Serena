import { Pool } from 'pg';
import {
  EventFactory,
  EventHandlerRegistry,
  FixedClock,
  IdempotencyService,
  OutboxDispatcher,
  PgOutbox,
  PgUnitOfWork,
  UuidV7Generator,
  noopLogger,
} from '../src/modules/shared-kernel/public-api';

/** Monta o shared-kernel real sobre o PostgreSQL de testes (nunca mockamos o banco). */
export function createKit() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('TEST_DATABASE_URL não definida');
  const pool = new Pool({ connectionString: url, max: 40 });
  const clock = new FixedClock('2026-12-09T12:00:00Z');
  const ids = new UuidV7Generator(clock);
  const uow = new PgUnitOfWork(pool);
  const outbox = new PgOutbox(uow, uow, clock);
  const events = new EventFactory(ids, clock);
  const registry = new EventHandlerRegistry();
  const dispatcher = new OutboxDispatcher(uow, uow, registry, clock, noopLogger, {
    maxAttempts: 3,
    baseDelayMs: 1_000,
  });
  const idempotency = new IdempotencyService(uow, uow, clock);

  async function reset(): Promise<void> {
    const { rows } = await pool.query<{ t: string }>(
      `SELECT format('%I.%I', schemaname, tablename) AS t FROM pg_tables
        WHERE schemaname IN ('platform','notifications','identity','professionals','patients','catalog','payments','credits','purchases','availability','cancellation_policy','scheduling','audit','privacy')
          AND tablename <> 'schema_migrations'`,
    );
    if (rows.length) await pool.query(`TRUNCATE ${rows.map((r) => r.t).join(', ')} CASCADE`);
  }

  return {
    pool,
    clock,
    ids,
    uow,
    outbox,
    events,
    registry,
    dispatcher,
    idempotency,
    reset,
    close: () => pool.end(),
  };
}
export type Kit = ReturnType<typeof createKit>;
