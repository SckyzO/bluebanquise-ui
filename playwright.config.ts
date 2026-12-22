import { defineConfig, devices } from '@playwright/test';
import { WORKERS } from './tests/workers';

// `make test-e2e` runs this in the Playwright container of docker-compose.yml, which sets
// PLAYWRIGHT_BASE_URL to the dev server of the compose network.
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
if (baseURL === undefined) {
  throw new Error('PLAYWRIGHT_BASE_URL is not set: run the e2e tests with `make test-e2e`.');
}

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  fullyParallel: true,
  workers: WORKERS,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
