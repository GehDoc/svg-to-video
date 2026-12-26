// For more info, see https://github.com/storybookjs/eslint-plugin-storybook#configuration-flat-config-format
import storybook from 'eslint-plugin-storybook';

import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';
import { defineConfig, globalIgnores } from 'eslint/config';

export default defineConfig([
  globalIgnores([
    'dist',
    '.next',
    'out',
    'storybook-static',
    'pages-site',
    'src/generated',
  ]),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    rules: {
      'react-refresh/only-export-components': 'off',
    },
  },
  {
    files: ['**/*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}'],
    ignores: [
      '**/*.test.{ts,tsx}',
      '**/*.spec.{ts,tsx}',
      '**/*.stories.{ts,tsx}',
      'src/test/**',
      'scripts/**',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@fixtures/*', '@fixtures/**', '**/tests/fixtures/**'],
              message:
                'Test fixtures under tests/fixtures/ are restricted to test and Storybook story files.',
            },
            {
              group: [
                '**/test/fixtures',
                '**/test/fixtures.*',
                '../test/fixtures',
                './test/fixtures',
              ],
              message:
                'JS test fixture factories under src/test/fixtures.ts are restricted to test and Storybook story files.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'ImportExpression[source.value=/^@fixtures\\/|tests\\/fixtures\\/|test\\/fixtures/]',
          message:
            'Test fixtures are restricted to test and Storybook story files.',
        },
        {
          selector:
            'CallExpression[callee.name="require"][arguments.0.value=/^@fixtures\\/|tests\\/fixtures\\/|test\\/fixtures/]',
          message:
            'Test fixtures are restricted to test and Storybook story files.',
        },
      ],
    },
  },
  ...storybook.configs['flat/recommended'],
]);
