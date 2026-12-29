import { defineConfig, devices } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8141';
// The inbox tests log in with a test password on a local store of their own, never the real inbox.
export const PASSWORD = 'local-test-password';
export default defineConfig({
  testDir: './tests',
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: 4,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [...(process.env.CI ? [['github'] as ['github']] : []), ['list'], ['html', { open: 'never' }]],
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [
    { name: 'rules', testMatch: /rules\.spec/ },
    { name: 'chromium', testMatch: /tests[\\/](page\.)?ui\.spec/, use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testMatch: /tests[\\/](page\.)?ui\.spec/, grep: /@mobile/, use: { ...devices['Pixel 7'] } },
    { name: 'inbox', testDir: './tests/inbox', use: { ...devices['Desktop Chrome'] } },
    // Screen formats: the most used phones, tablets and desktop screens (tests/formats/formats.ts), in Chromium.
    { name: 'formats', testDir: './tests/formats' },
  ],
  webServer: process.env.BASE_URL ? undefined : {
    command: `npx wrangler dev --port 8141 --ip 127.0.0.1 --var APP_PASSWORD:${PASSWORD} --persist-to .wrangler/test-state`,
    url: `${BASE_URL}/api/health`, reuseExistingServer: false, timeout: 120_000,
  },
});
