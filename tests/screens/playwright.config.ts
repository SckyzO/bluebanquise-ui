import { defineConfig } from '@playwright/test';
import { WORKERS } from '../workers';
import { RESULTS } from './results';

// `make test-screens` runs this twice in the Playwright container (tests/screens/screens.sh): first
// against the base image, which writes the pictures, then against the working tree's image, which
// must match them pixel for pixel. PLAYWRIGHT_BASE_URL is the server of the run.
const baseURL = process.env.PLAYWRIGHT_BASE_URL;
if (baseURL === undefined) {
  throw new Error('PLAYWRIGHT_BASE_URL is not set: compare the screens with `make test-screens`.');
}

export default defineConfig({
  testDir: '.',
  // Playwright empties its output folder at the start of each run: the base pictures stay out of it.
  outputDir: `${RESULTS}/run`,
  snapshotPathTemplate: `${RESULTS}/base/{projectName}/{arg}{ext}`,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
    // Any pixel that differs, by any amount, fails, but for those pixelmatch takes for anti-aliasing:
    // it does not count them, and Playwright cannot ask it to. screens.spec.ts compares the bytes too.
    toHaveScreenshot: { threshold: 0, maxDiffPixels: 0 },
  },
  fullyParallel: true,
  workers: WORKERS,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  // The charts draw their lines for 500 ms with requestAnimationFrame, which neither a frozen clock
  // nor the screenshot's `animations: 'disabled'` stops: without this, the last pixels of each
  // curve differ from one run to the next.
  use: {
    baseURL,
    reducedMotion: 'reduce',
    // Chromium otherwise rasters only the part of a tile that changed, and the edge of a rounded
    // corner can come out a shade apart from one run to the next: 5 to 11 of the 60 pictures
    // differed by 1 to 846 pixels between two runs of the same image without it, none with it.
    launchOptions: { args: ['--disable-partial-raster'] },
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'phone', use: { viewport: { width: 390, height: 844 } } },
  ],
});
