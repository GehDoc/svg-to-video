import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores(['dist', 'web', 'coverage', 'node_modules', 'out-dir']),
  {
    files: [
      'src/**/*.ts',
      'shared/**/*.ts',
      'tests/**/*.ts',
      'scripts/**/*.ts',
    ],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.browser,
      },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/**/*.ts', 'shared/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@fixtures/*', '@fixtures/**', '**/tests/fixtures/**'],
              message:
                'Test fixtures under tests/fixtures/ are restricted to test files.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'ImportExpression[source.value=/^@fixtures\\/|tests\\/fixtures\\//]',
          message:
            'Test fixtures under tests/fixtures/ are restricted to test files.',
        },
        {
          selector:
            'CallExpression[callee.name="require"][arguments.0.value=/^@fixtures\\/|tests\\/fixtures\\//]',
          message:
            'Test fixtures under tests/fixtures/ are restricted to test files.',
        },
      ],
    },
  },
]);
