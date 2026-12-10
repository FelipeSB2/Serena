import { defineConfig } from 'vitest/config';

// Convenção de nomes: *.unit.test.ts (sem I/O) e *.int.test.ts (PostgreSQL real — nunca mockamos o banco
// para testar invariantes). Integração exige TEST_DATABASE_URL (veja test/global-setup.ts).
export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.unit.test.ts'],
          environment: 'node',
        },
      },
      {
        test: {
          name: 'integration',
          include: ['src/**/*.int.test.ts'],
          environment: 'node',
          globalSetup: ['./test/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
