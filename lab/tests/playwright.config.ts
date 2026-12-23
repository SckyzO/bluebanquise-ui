import { defineConfig, devices } from '@playwright/test';

// The lab's browser tests, run by the browser service of lab/compose.test.yml (`make lab-test`) on
// the lab's network, which sets LAB_BBUI to BBUI behind Apache.
const baseURL = process.env.LAB_BBUI;
if (baseURL === undefined) {
  throw new Error('LAB_BBUI is not set: run the lab tests with `make lab-test`.');
}

export default defineConfig({
  testDir: './browser',
  // A folder of its own: Playwright empties it at each start, and the e2e runs keep their traces in
  // test-results/.
  outputDir: '../../test-results/lab-browser',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // One browser: its container has 1 GB, where tests/workers.ts allows up to 8.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
