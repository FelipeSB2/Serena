import path from 'node:path';
import { Pool } from 'pg';
import { migrate } from '../../modules/shared-kernel/public-api';

/** `pnpm migrate` — aplica as migrações pendentes (executar ANTES do código novo: expand/contract). */
async function main(): Promise<void> {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL não definida');
  const pool = new Pool({ connectionString: url });
  try {
    const { applied } = await migrate(pool, path.resolve(process.cwd(), 'src/modules'));
    console.log(applied.length ? `Migrações aplicadas: ${applied.join(', ')}` : 'Nada a migrar.');
  } finally {
    await pool.end();
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
