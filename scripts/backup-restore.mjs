#!/usr/bin/env node
/**
 * F6.5 (§14/§15.3) — dump lógico consistente e restauração verificada, sem
 * ferramentas externas (a distribuição embutida do PostgreSQL não traz
 * pg_dump/psql; o mesmo vale para qualquer host com só o driver `pg`).
 *
 * O arquivo gerado é data-only: a recuperação documentada no runbook é
 *   provisionar banco vazio → `migrate` (schema, testado no CI) → carregar dump.
 * O que este módulo prova de verdade:
 *   - o dump captura um snapshot consistente (uma transação REPEATABLE READ);
 *   - o load repõe TODAS as linhas de TODAS as tabelas com FK satisfeita;
 *   - sequences religadas (setval) para o banco restaurado continuar operando;
 *   - a tabela de controle do migrator volta idêntica (nenhuma pendência).
 *
 * Uso (a partir da raiz do repo):
 *   node scripts/backup-restore.mjs dump    --url URL --file dump.sql
 *   node scripts/backup-restore.mjs load    --url URL --file dump.sql
 *   node scripts/backup-restore.mjs counts  --url URL
 *   node scripts/backup-restore.mjs recreate --url URL   # derruba e recria o banco da URL
 *
 * A orquestração ponta a ponta (com RTO medido) está em scripts/backup-restore-test.sh.
 */
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

// `pg` não é dependência da raiz (pnpm workspace): resolve pelo apps/api.
const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { Client } = require('pg');

const args = process.argv.slice(2);
const command = args[0];
const opt = (name) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};

function fail(message) {
  console.error(`[backup-restore] ${message}`);
  process.exit(1);
}

if (!['dump', 'load', 'counts', 'recreate'].includes(command)) {
  fail('uso: dump|load|counts|recreate --url URL [--file dump.sql]');
}

const url = opt('url') ?? fail('--url é obrigatório');
const file = opt('file');

/** Escapa para literal E'...' (sem novas linhas cruas no arquivo — 1 statement/linha). */
function eStr(value) {
  const s = String(value);
  return (
    "E'" +
    s.replace(/\\/g, '\\\\').replace(/'/g, "''").replace(/\n/g, '\\n').replace(/\r/g, '\\r') +
    "'"
  );
}

/** Literal SQL por tipo da COLUNA (o driver devolve Date p/ temporal, string p/ numeric). */
function sqlValue(col, v) {
  if (v === null || v === undefined) return 'NULL';
  switch (col.data_type) {
    case 'boolean':
      return v ? 'TRUE' : 'FALSE';
    case 'smallint':
    case 'integer':
    case 'bigint':
    case 'real':
    case 'double precision':
      return String(v);
    case 'numeric':
      return typeof v === 'number' ? String(v) : eStr(v);
    case 'bytea':
      return v instanceof Buffer ? `E'\\x${v.toString('hex')}'` : eStr(v);
    case 'json':
    case 'jsonb':
      return eStr(JSON.stringify(v));
    case 'date':
      if (v instanceof Date) {
        // O driver devolve Date em meia-noite LOCAL: getters locais preservam a data.
        const p = (n) => String(n).padStart(2, '0');
        return eStr(`${v.getFullYear()}-${p(v.getMonth() + 1)}-${p(v.getDate())}`);
      }
      return eStr(v);
    case 'timestamp with time zone':
    case 'timestamp without time zone':
    case 'time with time zone':
    case 'time without time zone':
      return eStr(v instanceof Date ? v.toISOString() : v);
    default: {
      // text, uuid, enums e arrays (information_schema reporta 'ARRAY').
      if (Array.isArray(v)) {
        const items = v.map((x) =>
          typeof x === 'string'
            ? '"' + x.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
            : String(x),
        );
        return eStr('{' + items.join(',') + '}');
      }
      if (v instanceof Date) return eStr(v.toISOString());
      if (v instanceof Buffer) return `E'\\x${v.toString('hex')}'`;
      if (typeof v === 'object') return eStr(JSON.stringify(v));
      return eStr(v);
    }
  }
}

async function connect(dbUrl) {
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  return client;
}

async function listTables(client) {
  const { rows } = await client.query(
    `SELECT table_schema, table_name FROM information_schema.tables
      WHERE table_type = 'BASE TABLE'
        AND table_schema !~ '^pg_'
        AND table_schema <> 'information_schema'
      ORDER BY table_schema, table_name`,
  );
  return rows.map((r) => ({ schema: r.table_schema, table: r.table_name }));
}

/** Ordenação topológica por FK (o load satisfaz FK sem depender de privilégio algum). */
async function orderedTables(client) {
  const tables = await listTables(client);
  const key = (t) => `${t.schema}.${t.table}`;
  const names = new Set(tables.map(key));
  const { rows: fks } = await client.query(
    `SELECT ns1.nspname AS child_schema, c1.relname AS child_table,
            ns2.nspname AS parent_schema, c2.relname AS parent_table
       FROM pg_constraint con
       JOIN pg_class c1 ON c1.oid = con.conrelid
       JOIN pg_namespace ns1 ON ns1.oid = c1.relnamespace
       JOIN pg_class c2 ON c2.oid = con.confrelid
       JOIN pg_namespace ns2 ON ns2.oid = c2.relnamespace
      WHERE con.contype = 'f'`,
  );
  const deps = new Map(tables.map((t) => [key(t), new Set()]));
  for (const fk of fks) {
    const child = `${fk.child_schema}.${fk.child_table}`;
    const parent = `${fk.parent_schema}.${fk.parent_table}`;
    if (names.has(child) && names.has(parent) && child !== parent) {
      deps.get(child).add(parent);
    }
  }
  const done = new Set();
  const out = [];
  let progress = true;
  while (out.length < tables.length && progress) {
    progress = false;
    for (const t of tables) {
      const k = key(t);
      if (done.has(k)) continue;
      if ([...deps.get(k)].every((d) => done.has(d))) {
        done.add(k);
        out.push(t);
        progress = true;
      }
    }
  }
  // Ciclos (não existem hoje) entram por nome — o INSERT cairia em FK pendente
  // e o load falharia alto, nunca silenciosamente.
  for (const t of tables) if (!done.has(key(t))) out.push(t);
  return out;
}

async function tableCounts(client) {
  const tables = await orderedTables(client);
  const counts = {};
  for (const t of tables) {
    const { rows } = await client.query(
      `SELECT count(*)::int AS n FROM "${t.schema}"."${t.table}"`,
    );
    counts[`${t.schema}.${t.table}`] = rows[0].n;
  }
  return counts;
}

// ---------------------------------------------------------------- dump ----
if (command === 'dump') {
  if (!file) fail('dump exige --file');
  const client = await connect(url);
  const t0 = performance.now();
  await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ'); // snapshot consistente
  const tables = await orderedTables(client);
  const lines = [
    `-- Serena dump lógico (data-only) — ${new Date().toISOString()}`,
    `-- ${tables.length} tabelas; 1 statement por linha; FK em ordem topológica.`,
  ];
  let rows = 0;
  for (const t of tables) {
    const { rows: cols } = await client.query(
      `SELECT column_name, data_type, is_generated, column_default
         FROM information_schema.columns
        WHERE table_schema = $1 AND table_name = $2
        ORDER BY ordinal_position`,
      [t.schema, t.table],
    );
    const insertCols = cols.filter((c) => c.is_generated === 'NEVER');
    if (insertCols.length === 0) continue;
    const colList = insertCols.map((c) => `"${c.column_name}"`).join(',');
    const { rows: data } = await client.query(`SELECT * FROM "${t.schema}"."${t.table}"`);
    rows += data.length;
    const BATCH = 200;
    for (let i = 0; i < data.length; i += BATCH) {
      const chunk = data.slice(i, i + BATCH);
      const values = chunk
        .map((r) => '(' + insertCols.map((c) => sqlValue(c, r[c.column_name])).join(',') + ')')
        .join(',');
      lines.push(`INSERT INTO "${t.schema}"."${t.table}" (${colList}) VALUES ${values};`);
    }
  }
  await client.query('COMMIT');
  await client.end();
  writeFileSync(file, lines.join('\n') + '\n');
  console.log(
    JSON.stringify({
      command: 'dump',
      file,
      tables: tables.length,
      rows,
      ms: Math.round(performance.now() - t0),
    }),
  );
}

// ---------------------------------------------------------------- load ----
if (command === 'load') {
  if (!file) fail('load exige --file');
  const client = await connect(url);
  const t0 = performance.now();
  const sql = readFileSync(file, 'utf8');
  const statements = sql.split('\n').filter((l) => l.length > 0 && !l.startsWith('--'));
  await client.query('BEGIN');
  // O banco-alvo já foi migrado: o estado do migrator é substituído pelo do
  // dump (a origem é a verdade do backup).
  await client.query('TRUNCATE platform.schema_migrations');
  for (const statement of statements) {
    await client.query(statement);
  }
  // Sequências (serial/identity): religa para o máximo restaurado.
  const { rows: seqs } = await client.query(
    `SELECT ns.nspname AS schema, c.relname AS table_name, a.attname AS column_name,
            pg_get_serial_sequence(format('%I.%I', ns.nspname, c.relname), a.attname) AS seq
       FROM pg_class c
       JOIN pg_namespace ns ON ns.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
      WHERE c.relkind = 'r' AND ns.nspname !~ '^pg_'
        AND ns.nspname <> 'information_schema'
        AND pg_get_serial_sequence(format('%I.%I', ns.nspname, c.relname), a.attname) IS NOT NULL`,
  );
  for (const s of seqs) {
    const { rows } = await client.query(
      `SELECT COALESCE(max("${s.column_name}"), 0)::bigint AS max FROM "${s.schema}"."${s.table_name}"`,
    );
    const max = rows[0].max;
    if (max > 0) {
      await client.query('SELECT setval($1, $2, true)', [s.seq, max]);
    } else {
      await client.query('SELECT setval($1, 1, false)', [s.seq]);
    }
  }
  await client.query('COMMIT');
  await client.end();
  console.log(
    JSON.stringify({
      command: 'load',
      file,
      statements: statements.length,
      sequences: seqs.length,
      ms: Math.round(performance.now() - t0),
    }),
  );
}

// -------------------------------------------------------------- counts ----
if (command === 'counts') {
  const client = await connect(url);
  const counts = await tableCounts(client);
  await client.end();
  console.log(JSON.stringify(counts));
}

// ------------------------------------------------------------ recreate ----
if (command === 'recreate') {
  const target = new URL(url);
  const dbName = target.pathname.replace(/^\//, '');
  if (!dbName) fail('URL sem banco');
  const admin = await connect(
    `${target.protocol}//${target.username}:${target.password}@${target.host}/postgres`,
  );
  await admin.query(`DROP DATABASE IF EXISTS "${dbName}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${dbName}"`);
  await admin.end();
  console.log(JSON.stringify({ command: 'recreate', database: dbName }));
}
