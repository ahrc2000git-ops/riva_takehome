// Playwright configuration for serial, real-HTTP Chromium journeys against already-running Riva services.
import { defineConfig } from '@playwright/test';

const timelineUrl = process.env['TIMELINE_BASE_URL'] ?? 'http://localhost:4200';
const staysUrl = process.env['STAYS_BASE_URL'] ?? 'http://localhost:4201';
const apiUrl = process.env['API_BASE_URL'] ?? 'http://localhost:5050';

export default defineConfig({
  testDir: './specs',
  outputDir: './test-results',
  globalSetup: './support/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: { timeout: 15_000 },
  reporter: [['list'], ['html', { outputFolder: 'playwright-report', open: 'never' }]],
  use: {
    baseURL: timelineUrl,
    timezoneId: 'UTC',
    viewport: { width: 1440, height: 900 },
    actionTimeout: 15_000,
    navigationTimeout: 30_000,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    extraHTTPHeaders: { 'X-Riva-E2E': 'real-http' },
  },
  projects: [{
    name: 'chromium',
    use: { browserName: 'chromium' },
  }],
  metadata: { timelineUrl, staysUrl, apiUrl },
});
