import { defineConfig } from '@playwright/test';

// `make docs-demo` runs this in the Playwright container (tests/pages/demo.sh), in front of a server
// that answers as GitHub Pages does.
const baseURL = 'http://127.0.0.1:4173/bluebanquise-ui/';

export default defineConfig({
  testDir: '.',
  outputDir: '../../test-results/pages',
  timeout: 30_000,
  expect: { timeout: 15_000 },
  workers: 1,
  forbidOnly: true,
  reporter: 'list',
  use: { baseURL, trace: 'retain-on-failure' },
  webServer: {
    command: 'node serve.mjs ../../dist-wiki /bluebanquise-ui/ 4173',
    url: baseURL,
  },
});
