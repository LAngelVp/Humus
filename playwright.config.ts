import { defineConfig } from '@playwright/test';

const baseURL = process.env['CV_TEST_URL'] ?? 'http://127.0.0.1:4317';
export default defineConfig({
  testDir: './e2e', workers: 1, timeout: 60000,
  use: { baseURL, locale: 'es', launchOptions: { executablePath: process.env['PW_CHROMIUM_EXECUTABLE'] } },
  projects: [
    { name: 'escritorio', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'movil', use: { viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true } },
  ],
  webServer: process.env['CV_TEST_URL'] ? undefined : {
    command: 'npm start -- --host 127.0.0.1 --port 4317', url: baseURL, reuseExistingServer: !process.env['CI'], timeout: 120000,
  },
});