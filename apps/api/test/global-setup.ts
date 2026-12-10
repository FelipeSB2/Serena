import path from 'node:path';
import { Pool } from 'pg';
import { migrate } from '../src/modules/shared-kernel/public-api';

/** Recria os schemas do zero e aplica TODAS as migrações (testa "migrar do zero" em toda execução). */
export default async function setup(): Promise<void> {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) {
    throw new Error(
      'TEST_DATABASE_URL não definida. Ex.: postgres://psico:psico@localhost:5432/psicomanager_test (docker compose up -d db)',
    );
  }
  const pool = new Pool({ connectionString: url });
  try {
    const { rows } = await pool.query<{ schema_name: string }>(
      `SELECT schema_name FROM information_schema.schemata
        WHERE schema_name NOT LIKE 'pg\\_%' AND schema_name NOT IN ('information_schema','public')`,
    );
    for (const r of rows) await pool.query(`DROP SCHEMA "${r.schema_name}" CASCADE`);
    await migrate(pool, path.resolve(__dirname, '../src/modules'));
  } finally {
    await pool.end();
  }
}
