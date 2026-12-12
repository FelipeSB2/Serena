import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Pool } from 'pg';

export interface MigrationFile {
  id: string; // ex.: 0001_platform_init
  module: string;
  file: string;
  sql: string;
  checksum: string;
}

/**
 * Descobre `src/modules/<modulo>/infrastructure/migrations/NNNN_descricao.sql` e aplica em ORDEM GLOBAL
 * (pelo nome do arquivo). Migrações aplicadas são imutáveis: o checksum é verificado a cada execução
 * (seção 8.3). Correções vão em nova migração.
 */
export async function discoverMigrations(modulesRoot: string): Promise<MigrationFile[]> {
  const found: MigrationFile[] = [];
  for (const mod of await readdir(modulesRoot, { withFileTypes: true })) {
    if (!mod.isDirectory()) continue;
    const dir = path.join(modulesRoot, mod.name, 'infrastructure', 'migrations');
    let files: string[];
    try {
      files = await readdir(dir);
    } catch {
      continue;
    }
    for (const f of files.filter((x) => x.endsWith('.sql'))) {
      const sql = await readFile(path.join(dir, f), 'utf8');
      found.push({
        id: f.replace(/\.sql$/, ''),
        module: mod.name,
        file: path.join(dir, f),
        sql,
        checksum: createHash('sha256').update(sql).digest('hex'),
      });
    }
  }
  found.sort((a, b) => a.id.localeCompare(b.id));

  const prefixes = new Set<string>();
  for (const m of found) {
    const prefix = m.id.split('_')[0]!;
    if (!/^\d{4}$/.test(prefix))
      throw new Error(`Migração com nome inválido (esperado NNNN_*.sql): ${m.id}`);
    if (prefixes.has(prefix)) throw new Error(`Prefixo de migração duplicado: ${prefix} (${m.id})`);
    prefixes.add(prefix);
  }
  return found;
}

/** Opções do migrador (F6.4): `to` = aplicar tudo com id ESTRITAMENTE ANTERIOR
 *  (fronteira exclusiva) — usado pelo teste de migração INCREMENTAL. */
export interface MigrateOptions {
  to?: string;
}

export async function migrate(
  pool: Pool,
  modulesRoot: string,
  options: MigrateOptions = {},
): Promise<{ applied: string[] }> {
  const discovered = await discoverMigrations(modulesRoot);
  const migrations = options.to ? discovered.filter((m) => m.id < options.to!) : discovered;
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query('SELECT pg_advisory_lock(727001)'); // um migrador por vez
    await client.query(`CREATE SCHEMA IF NOT EXISTS platform`);
    await client.query(`
      CREATE TABLE IF NOT EXISTS platform.schema_migrations (
        id text PRIMARY KEY,
        module text NOT NULL,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`);
    const { rows } = await client.query<{ id: string; checksum: string }>(
      `SELECT id, checksum FROM platform.schema_migrations`,
    );
    const done = new Map(rows.map((r) => [r.id, r.checksum]));

    for (const m of migrations) {
      const prior = done.get(m.id);
      if (prior !== undefined) {
        if (prior !== m.checksum) {
          throw new Error(
            `Migração ${m.id} foi alterada após aplicada (checksum diferente). Crie uma nova migração.`,
          );
        }
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(m.sql);
        await client.query(
          `INSERT INTO platform.schema_migrations (id, module, checksum) VALUES ($1,$2,$3)`,
          [m.id, m.module, m.checksum],
        );
        await client.query('COMMIT');
        applied.push(m.id);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Falha na migração ${m.id}: ${(e as Error).message}`, { cause: e });
      }
    }
    return { applied };
  } finally {
    await client.query('SELECT pg_advisory_unlock(727001)').catch(() => undefined);
    client.release();
  }
}
