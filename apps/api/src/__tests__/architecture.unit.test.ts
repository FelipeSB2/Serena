import { spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '../..');
const probe = path.join(root, 'src/modules/zz-arch-probe');

function cruise() {
  const r = spawnSync(
    'npx',
    ['depcruise', 'src', '--config', '.dependency-cruiser.cjs', '--output-type', 'err'],
    {
      cwd: root,
      encoding: 'utf8',
    },
  );
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

function plant(file: string, content: string): void {
  mkdirSync(path.dirname(path.join(probe, file)), { recursive: true });
  writeFileSync(path.join(probe, file), content);
}

afterAll(() => rmSync(probe, { recursive: true, force: true }));

/**
 * Testa os testes: garante que as regras de arquitetura realmente BARRAM violações
 * (evita o "verde falso" de um verificador que não analisa nada).
 */
describe('regras de arquitetura (dependency-cruiser)', () => {
  it('o código atual não viola nenhuma regra', () => {
    const { code, out } = cruise();
    expect(out).not.toMatch(/error/i);
    expect(code).toBe(0);
  });

  it('barra importar internals de outro módulo (só via public-api)', () => {
    plant(
      'application/bad.ts',
      `import { migrate } from '../../shared-kernel/infrastructure/migrator';\nexport const x = migrate;\n`,
    );
    const { code, out } = cruise();
    expect(code).not.toBe(0);
    expect(out).toContain('cross-module-only-via-public-api');
    rmSync(probe, { recursive: true, force: true });
  });

  it('barra domain importar infrastructure ou driver de banco', () => {
    plant('infrastructure/repo.ts', `export const r = 1;\n`);
    plant(
      'domain/bad.ts',
      `import { r } from '../infrastructure/repo';\nimport { Pool } from 'pg';\nexport const x = [r, Pool];\n`,
    );
    const { code, out } = cruise();
    expect(code).not.toBe(0);
    expect(out).toContain('domain-is-pure');
    expect(out).toContain('domain-no-frameworks');
    rmSync(probe, { recursive: true, force: true });
  });

  it('barra módulo importando platform e dependência circular', () => {
    plant('a.ts', `import './b';\nimport '../../platform/logger';\n`);
    plant('b.ts', `import './a';\n`);
    const { code, out } = cruise();
    expect(code).not.toBe(0);
    expect(out).toContain('modules-do-not-import-platform-or-app');
    expect(out).toContain('no-circular');
    rmSync(probe, { recursive: true, force: true });
  });
});
