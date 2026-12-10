/**
 * Testes de arquitetura (seção 3.3 do plano). Rodam em todo PR: `pnpm arch`.
 * Camadas por módulo: domain → nada; application → domain; infrastructure → application/domain;
 * interface → application. Entre módulos: somente via `<modulo>/public-api`.
 */
const MODULE = '^src/modules/([^/]+)/';

/** @type {import('dependency-cruiser').IConfiguration} */
module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      comment: 'Dependências circulares são proibidas (o grafo de módulos deve ser acíclico).',
      from: {},
      to: { circular: true },
    },
    {
      name: 'domain-is-pure',
      severity: 'error',
      comment:
        'domain não conhece application, infrastructure, interface, framework nem driver de banco.',
      from: { path: MODULE + 'domain/' },
      to: {
        path: [MODULE + '(application|infrastructure|interface)/', '^src/platform/'],
        pathNot: '^src/modules/shared-kernel/domain/',
      },
    },
    {
      name: 'domain-no-frameworks',
      severity: 'error',
      from: { path: MODULE + 'domain/' },
      to: { path: 'node_modules/(@nestjs/[^/]+|pg|express|pino|zod)/' },
    },
    {
      name: 'application-no-outer-layers',
      severity: 'error',
      comment:
        'application depende só de domain (e portas próprias); nunca de infrastructure/interface.',
      from: { path: MODULE + 'application/' },
      to: { path: [MODULE + '(infrastructure|interface)/', '^src/platform/'] },
    },
    {
      name: 'application-no-frameworks',
      severity: 'error',
      from: { path: MODULE + 'application/' },
      to: { path: 'node_modules/(@nestjs/[^/]+|pg|express)/' },
    },
    {
      name: 'infrastructure-no-interface',
      severity: 'error',
      from: { path: MODULE + 'infrastructure/' },
      to: { path: MODULE + 'interface/' },
    },
    {
      name: 'infrastructure-no-nest',
      severity: 'error',
      from: { path: MODULE + 'infrastructure/' },
      to: { path: 'node_modules/@nestjs/[^/]+/' },
    },
    {
      name: 'cross-module-only-via-public-api',
      severity: 'error',
      comment: 'Um módulo só importa outro via <modulo>/public-api.ts. Todo o resto é privado.',
      from: { path: '^src/modules/([^/]+)/' },
      to: {
        path: '^src/modules/([^/]+)/',
        pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/public-api\\.ts$'],
      },
    },
    {
      name: 'modules-do-not-import-platform-or-app',
      severity: 'error',
      comment: 'platform e composition root dependem dos módulos, nunca o contrário.',
      from: { path: '^src/modules/' },
      to: { path: ['^src/platform/', '^src/(main|app\\.module)\\.ts$'] },
    },
    {
      name: 'shared-kernel-depends-on-nothing',
      severity: 'error',
      from: { path: '^src/modules/shared-kernel/' },
      to: { path: '^src/modules/', pathNot: '^src/modules/shared-kernel/' },
    },
    {
      name: 'no-test-code-in-production',
      severity: 'error',
      from: { path: '^src/', pathNot: ['__tests__', '\\.test\\.ts$'] },
      to: { path: ['__tests__', '\\.test\\.ts$', '^test/'] },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsConfig: { fileName: 'tsconfig.json' },
    tsPreCompilationDeps: true,
    exclude: { path: '\\.(sql|md)$' },
  },
};
