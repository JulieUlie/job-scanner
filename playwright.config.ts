import { defineConfig, devices } from '@playwright/test';

const BASE_URL = process.env.BASE_URL ?? 'http://127.0.0.1:8140';
export default defineConfig({
  testDir: './tests',
  reporter: [['list']],
  use: { baseURL: BASE_URL, trace: 'retain-on-failure' },
  projects: [
    { name: 'rules', testMatch: /rules\.spec/ },
    { name: 'chromium', testMatch: /ui\.spec/, use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testMatch: /ui\.spec/, grep: /@mobile/, use: { ...devices['Pixel 7'] } },
    // Screen formats: the most used phones, tablets and desktop screens (tests/formats/formats.ts), in Chromium.
    { name: 'formats', testDir: './tests/formats' },
  ],
  webServer: process.env.BASE_URL ? undefined : { command: 'node scripts/serve.mjs 8140', url: BASE_URL, reuseExistingServer: true },
});
