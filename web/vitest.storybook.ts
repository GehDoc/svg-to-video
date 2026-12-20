import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'node:url';
import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';

const dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    storybookTest({
      configDir: path.join(dirname, '.storybook'),
    }),
  ],
  resolve: {
    alias: {
      '@shared': path.resolve(dirname, '../shared'),
      '@fixtures': path.resolve(dirname, '../tests/fixtures'),
    },
  },
  test: {
    name: 'storybook',
    fileParallelism: false,
    maxWorkers: 1,
    browser: {
      enabled: true,
      headless: true,
      fileParallelism: false,
      provider: playwright({
        contextOptions: {
          colorScheme:
            (process.env.STORYBOOK_THEME as 'light' | 'dark') || 'light',
        },
      }),
      instances: [{ browser: 'chromium' }],
    },
  },
});
