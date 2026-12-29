import { defineConfig } from '@playwright/test';

const baseURL = process.env['CV_TEST_URL'] ?? 'http://127.0.0.1:4318';
export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 60000,
  use: { baseURL, locale: 'es', launchOptions: { executablePath: process.env['PW_CHROMIUM_EXECUTABLE'] } },
  projects: [
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 }, timezoneId:'America/Mexico_City' } },
    { name: 'movil', use: { viewport: { width: 360, height: 800 }, timezoneId:'Pacific/Auckland', isMobile: true, hasTouch: true } },
  ],
  webServer: process.env['CV_TEST_URL'] ? undefined : {
    command: 'node tools/preview.mjs', url: baseURL, reuseExistingServer: false, timeout: 30000,
  },
});