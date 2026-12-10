import { ConflictError } from '../domain/errors';
import type { Clock } from '../domain/clock';
import type { Database } from './database';
import type { TransactionManager } from './transaction-manager';

/**
 * Idempotência de comandos (header `Idempotency-Key`, seção 10; P8).
 * A reserva da chave e a execução do comando ocorrem NA MESMA transação:
 *  - chamadas concorrentes com a mesma chave esperam a primeira confirmar e recebem a MESMA resposta;
 *  - se a primeira falhar (rollback), a chave é liberada e a repetição pode executar de novo.
 */
export class IdempotencyService {
  constructor(
    private readonly db: Database,
    private readonly txm: TransactionManager,
    private readonly clock: Clock,
  ) {}

  async execute<T>(
    params: { scope: string; key: string; requestHash: string },
    command: () => Promise<T>,
  ): Promise<{ result: T; replayed: boolean }> {
    return this.txm.run(async () => {
      const reserved = await this.db.query(
        `INSERT INTO platform.idempotency_keys (scope, key, request_hash, created_at)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (scope, key) DO NOTHING`,
        [params.scope, params.key, params.requestHash, this.clock.now()],
      );

      if (reserved.rowCount === 1) {
        const result = await command();
        await this.db.query(
          `UPDATE platform.idempotency_keys SET response = $3::jsonb
            WHERE scope = $1 AND key = $2`,
          [params.scope, params.key, JSON.stringify(result ?? null)],
        );
        return { result, replayed: false };
      }

      const existing = await this.db.query<{ request_hash: string; response: T }>(
        `SELECT request_hash, response FROM platform.idempotency_keys WHERE scope = $1 AND key = $2`,
        [params.scope, params.key],
      );
      const row = existing.rows[0];
      if (!row || row.request_hash !== params.requestHash) {
        throw new ConflictError(
          'IDEMPOTENCY_KEY_REUSED',
          'A Idempotency-Key já foi usada com um conteúdo diferente.',
        );
      }
      return { result: row.response, replayed: true };
    });
  }
}
