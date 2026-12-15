import { defineConfig, devices } from '@playwright/test';

const staticUrl = process.env.PLAYWRIGHT_STATIC_URL;

export default defineConfig({
  timeout: 30000,
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: process.env.CI ? 1 : undefined,
  reporter: 'html',
  use: {
    baseURL: staticUrl || 'http://localhost:3000',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      testIgnore: '**/demo.spec.ts',
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'demo',
      testMatch: '**/demo.spec.ts',
      fullyParallel: false,
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: staticUrl
    ? undefined
    : {
        command: 'npm run dev',
        url: 'http://localhost:3000',
        reuseExistingServer: !process.env.CI,
      },
});
