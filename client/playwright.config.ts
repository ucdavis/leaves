import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  forbidOnly: !!process.env.CI,
  outputDir: '../output/playwright/results',
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: '../output/playwright/report' }],
    ['./e2e/accessibility-reporter.ts'],
  ],
  retries: 0,
  testDir: './e2e',
  timeout: 60_000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.A11Y_BASE_URL || 'http://127.0.0.1:5173',
    locale: 'en-US',
    navigationTimeout: 20_000,
    screenshot: 'only-on-failure',
    timezoneId: 'America/Los_Angeles',
    trace: 'retain-on-failure',
  },
  workers: 1,
});
