import { AsyncLocalStorage } from 'node:async_hooks';
import type { Pool, PoolClient } from 'pg';
import type { Database, QueryResult } from '../../application/database';
import type { TransactionManager, TransactionOptions } from '../../application/transaction-manager';

/**
 * Implementa Database + TransactionManager sobre um Pool do `pg`.
 * A transação corrente viaja em AsyncLocalStorage: quem chama `query` dentro de `run`
 * usa a MESMA conexão, sem precisar receber o cliente por parâmetro.
 */
export class PgUnitOfWork implements Database, TransactionManager {
  private readonly als = new AsyncLocalStorage<PoolClient>();

  constructor(private readonly pool: Pool) {}

  async query<R = Record<string, unknown>>(
    text: string,
    params: readonly unknown[] = [],
  ): Promise<QueryResult<R>> {
    const target = this.als.getStore() ?? this.pool;
    const res = await target.query(text, params as unknown[]);
    return { rows: res.rows as R[], rowCount: res.rowCount ?? 0 };
  }

  isActive(): boolean {
    return this.als.getStore() !== undefined;
  }

  async run<T>(fn: () => Promise<T>, options: TransactionOptions = {}): Promise<T> {
    // F5.2 (`independent`): transação PRÓPRIA mesmo com uma ativa — o ALS.run
    // interno SOMBREIA a store externa para todo o callback (e a externa segue
    // dona do próprio commit/rollback). Ex.: aviso que sobrevive ao rollback.
    if (this.isActive() && !options.independent) return fn(); // participa da corrente

    const client = await this.pool.connect();
    let broken = false;
    try {
      await client.query('BEGIN');
      if (options.tenantId) {
        await client.query(`SELECT set_config('app.professional_id', $1, true)`, [
          options.tenantId,
        ]);
      }
      const result = await this.als.run(client, fn);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true; // conexão em estado incerto: descarta em vez de devolver ao pool
      }
      throw error;
    } finally {
      client.release(broken ? true : undefined);
    }
  }
}
