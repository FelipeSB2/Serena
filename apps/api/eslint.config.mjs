import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'node_modules', '.dependency-cruiser.cjs'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // P5: o "agora" vem sempre do Clock injetado (shared-kernel/domain/clock.ts).
      'no-restricted-syntax': [
        'error',
        {
          selector: "NewExpression[callee.name='Date'][arguments.length=0]",
          message: 'Use o Clock injetado em vez de new Date().',
        },
        {
          selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
          message: 'Use o Clock injetado em vez de Date.now().',
        },
      ],
    },
  },
  {
    // Único lugar autorizado a ler o relógio do sistema.
    files: ['src/modules/shared-kernel/domain/clock.ts', 'test/**'],
    rules: { 'no-restricted-syntax': 'off' },
  },
);
