import { defineConfig } from '@playwright/test';
import { STILL } from '../still';
import { WORKERS } from '../workers';

// `make docs-pictures` runs this in the Playwright container (tests/pictures/pictures.sh), which
// says where the demo is and where the pictures go.
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
const results = process.env.PICTURES_RESULTS;
if (baseURL === undefined || results === undefined) {
  throw new Error(
    'PLAYWRIGHT_BASE_URL or PICTURES_RESULTS is not set: take the pictures with `make docs-pictures`.'
  );
}

export default defineConfig({
  testDir: '.',
  // From this folder, where the results are named from the repository.
  outputDir: `../../${results}/run`,
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  workers: WORKERS,
  // A test.only left in the spec would pass with a part of the set.
  forbidOnly: true,
  reporter: 'list',
  use: {
    baseURL,
    ...STILL,
    viewport: { width: 2560, height: 1440 },
    trace: 'retain-on-failure',
  },
});
