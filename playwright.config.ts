import { defineConfig, devices } from '@playwright/test';

// The whole suite keeps the machine busy for minutes, so it only runs when asked for by name (AGENTS.md, E2E).
if (process.argv[2] === 'test' && !process.env.STUDIO_E2E_FULL && !process.env.CI && !process.argv.some((arg) => /\.spec\.ts|^--(list|last-failed|help)$/.test(arg))) {
  throw new Error('Name the specs to run: npx playwright test e2e/<name>.spec.ts. For all of them, before merging to main: npm run test:e2e:full');
}

/**
 * Playwright E2E configuration for VS Studio
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  // Each worker starts its own API and client servers (e2e/fixtures.ts), so spec files run in parallel.
  workers: Number(process.env.STUDIO_E2E_WORKERS || 4),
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
