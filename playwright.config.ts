import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration for VS Studio
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  // Each worker starts its own API and client servers (e2e/fixtures.ts), so spec files run in parallel.
  workers: Number(process.env.STUDIO_E2E_WORKERS || 2),
  timeout: 45000,
  expect: {
    timeout: 8000,
  },
  reporter: [['list']],
  use: {
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1720, height: 1080 },
      },
    },
  ],
});
