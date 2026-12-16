import { defineConfig, devices } from '@playwright/test';

/**
 * Playwright E2E configuration for VS Studio
 */
export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  timeout: 45000,
  expect: {
    timeout: 8000,
  },
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:3100',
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
  webServer: [
    {
      command: 'node --import tsx server/src/index.ts',
      env: { PORT:'3131', STUDIO_COMFYUI_URL:'http://127.0.0.1:3198', STUDIO_VOICE_E2E_MOCK:'1', STUDIO_VOICE_E2E_MOCK_URL:'http://127.0.0.1:3199', STUDIO_HOME:process.cwd()+'/.tmp-e2e/registry', STUDIO_ORIGINS:'http://127.0.0.1:3100', STUDIO_REVEAL_DISABLED:'1' },
      url: 'http://127.0.0.1:3131/api/health',
      reuseExistingServer: process.env.STUDIO_E2E_REUSE === '1',
      timeout: 15000,
    },
    {
      command: 'npm --workspace=client run dev',
      env: {
        STUDIO_CLIENT_PORT: '3100',
        STUDIO_API_URL: 'http://127.0.0.1:3131',
        VITE_GLITCHTIP_DSN: 'http://e2ekey@127.0.0.1:3197/1',
        // Override client/.env.local so e2e asserts the default (bodies off).
        VITE_GLITCHTIP_FULL_PAYLOADS: 'false',
      },
      url: 'http://127.0.0.1:3100',
      reuseExistingServer: process.env.STUDIO_E2E_REUSE === '1',
      timeout: 15000,
    },
  ],
});
