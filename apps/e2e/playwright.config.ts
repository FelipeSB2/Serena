import { defineConfig } from '@playwright/test';

/**
 * Testes de UI do Serena: landing + web-patient (/app) + web-admin (/admin),
 * contra a API REAL (banco serena_test, porta 3100) servindo os `dist` das SPAs.
 * Exige `vite build` das duas SPAs antes (o pipeline roda build:web antes de test:ui).
 */
export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  fullyParallel: false,
  workers: 1, // estado compartilhado no banco — sem paralelismo entre specs
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
    trace: 'retain-on-failure',
    locale: 'pt-BR',
  },
  webServer: {
    command: 'node e2e-server.mjs',
    url: 'http://127.0.0.1:3100/healthz',
    reuseExistingServer: false,
    timeout: 120_000,
  },
  outputDir: './test-results',
});
