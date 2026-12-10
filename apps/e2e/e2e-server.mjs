/**
 * Boot determinístico da API para os testes de UI:
 *  1. reseta o banco `serena_test` (schema público do zero);
 *  2. aplica as migrações;
 *  3. cria a profissional de seed com senha inicial CONHECIDA (troca obrigatória no
 *     1º login — o teste do painel exercita exatamente esse fluxo da F1.4);
 *  4. sobe a API em :3100 em primeiro plano (o Playwright mata o processo ao final).
 *
 * Não usa pnpm: invoca o `tsx` do workspace diretamente (o sandbox não expõe pnpm no PATH).
 */
import { execSync, spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../..');
const API_DIR = path.join(REPO, 'apps/api');
const TSX = path.join(API_DIR, 'node_modules/.bin/tsx');

export const E2E_PORT = 3100;
/** CI publica o Postgres em localhost:5432; o sandbox usa o embutido em 54329. */
export const E2E_DB_URL =
  process.env.E2E_DATABASE_URL ?? 'postgres://serena:serena@127.0.0.1:54329/serena_test';
export const E2E_PROFESSIONAL_EMAIL = 'e2e-psicologa@serena.local';
export const E2E_PROFESSIONAL_INITIAL_PASSWORD = 'Inicial#E2e-2026';

function fail(message) {
  console.error(`[e2e-server] ${message}`);
  process.exit(1);
}

function freePort() {
  try {
    const out = execSync("ss -ltnpH 'sport = :3100' 2>/dev/null || true", {
      encoding: 'utf8',
    });
    const pids = [...new Set([...out.matchAll(/pid=(\d+)/g)].map((m) => m[1]))];
    for (const pid of pids) {
      console.log(`[e2e-server] encerrando processo órfão ${pid} na porta 3100`);
      try {
        process.kill(Number(pid), 'SIGKILL');
      } catch {
        /* já morreu */
      }
    }
    if (pids.length > 0) {
      execSync('sleep 0.5');
    }
  } catch {
    /* ss indisponível (CI) — segue sem limpeza */
  }
}

async function resetDatabase() {
  const client = new Client({ connectionString: E2E_DB_URL });
  await client.connect();
  // Derruba TODOS os schemas de módulos (identity, catalog, patients…), não só o public —
  // mesmo critério do global-setup dos testes de integração da API.
  const { rows } = await client.query(
    'SELECT schema_name FROM information_schema.schemata ' +
      "WHERE schema_name NOT LIKE 'pg\\_%' AND schema_name <> 'information_schema'",
  );
  for (const r of rows) {
    await client.query(`DROP SCHEMA "${r.schema_name}" CASCADE`);
  }
  await client.query('CREATE SCHEMA public');
  await client.end();
  console.log(`[e2e-server] banco serena_test resetado (${rows.length} schemas removidos)`);
}

function run(args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(TSX, ['--env-file-if-exists=.env', ...args], {
      cwd: API_DIR,
      env: { ...process.env, ...env },
      stdio: 'inherit',
    });
    child.on('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`comando falhou: tsx ${args.join(' ')}`)),
    );
    child.on('error', reject);
  });
}

if (!existsSync(TSX)) fail('tsx não encontrado — rode pnpm install antes dos testes de UI');

freePort();
await resetDatabase();
await run(['src/platform/cli/migrate.ts'], { DATABASE_URL: E2E_DB_URL });
await run(['src/platform/cli/seed.ts'], {
  DATABASE_URL: E2E_DB_URL,
  SEED_PROFESSIONAL_EMAIL: E2E_PROFESSIONAL_EMAIL,
  SEED_PROFESSIONAL_NAME: 'Dra. E2E (teste)',
  SEED_PROFESSIONAL_PASSWORD: E2E_PROFESSIONAL_INITIAL_PASSWORD,
});
console.log('[e2e-server] seed pronto — subindo a API em :3100');

const api = spawn(TSX, ['--env-file-if-exists=.env', 'src/main.ts'], {
  cwd: API_DIR,
  env: { ...process.env, DATABASE_URL: E2E_DB_URL, PORT: String(E2E_PORT) },
  stdio: 'inherit',
});

// Primeiro plano: o Playwright gerencia o ciclo de vida deste processo.
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    api.kill(signal);
  });
}
api.on('exit', (code) => process.exit(code ?? 1));
