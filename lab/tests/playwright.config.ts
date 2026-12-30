import { defineConfig, devices } from '@playwright/test';

// The lab's browser tests, run by the browser service of lab/compose.test.yml (`make lab-test`) on
// the lab's network, which sets LAB_BBUI to BBUI behind Apache.
const baseURL = process.env.LAB_BBUI;
if (baseURL === undefined) {
  throw new Error('LAB_BBUI is not set: run the lab tests with `make lab-test`.');
}

// A tool stops during each: alone, after the others, and by its name only (lab/lab.sh).
const OUTAGE = '**/outage.spec.ts';
const OUTAGE_LOKI = '**/outage-loki.spec.ts';
const OUTAGE_CLAIMS = '**/outage-claims.spec.ts';

export default defineConfig({
  testDir: './browser',
  // A folder of its own: Playwright empties it at each start, and the e2e runs keep their traces in
  // test-results/.
  outputDir: '../../test-results/lab-browser',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  // One browser: the memory limit of its container is measured for one (lab/compose.test.yml), where
  // tests/workers.ts allows up to 8.
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  projects: [
    {
      name: 'chromium',
      testIgnore: [OUTAGE, OUTAGE_LOKI, OUTAGE_CLAIMS],
      use: { ...devices['Desktop Chrome'] },
    },
    {
      name: 'outage',
      default: false,
      testMatch: OUTAGE,
      // The run before it keeps its traces.
      outputDir: '../../test-results/lab-browser-outage',
      // Two failed reads 15 s apart, the restart, then a scrape 30 s apart from the next.
      timeout: 240_000,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // With the slow lab tests (`make lab-test-slow`).
      name: 'outage-loki',
      default: false,
      testMatch: OUTAGE_LOKI,
      outputDir: '../../test-results/lab-browser-outage-loki',
      // Four failed reads 30 s apart, then up to 5 min before Alloy sends again what it kept, and
      // 6 min from the restart before the page that opened meanwhile says that lines may be missing:
      // about 10 min, and 14 on a loaded machine.
      timeout: 900_000,
      use: { ...devices['Desktop Chrome'] },
    },
    {
      // After it. It opens no page.
      name: 'outage-claims',
      default: false,
      testMatch: OUTAGE_CLAIMS,
      outputDir: '../../test-results/lab-browser-outage-claims',
      // 5 min without Prometheus, then its restart and the 2 min of the claim.
      timeout: 780_000,
    },
  ],
});
