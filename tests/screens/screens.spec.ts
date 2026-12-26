// The pages `make test-screens` compares: one picture of each, per project of
// tests/screens/playwright.config.ts, taken the same way on the base and on the working tree.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { openSettings } from '../e2e/helpers';
import { RESULTS, SIDE } from './results';

// The simulator builds its world from the clock at load: a fixed time gives the same cluster, the
// same history and the same ages on both sides. Timers keep running, so the page settles.
const FROZEN = new Date('2026-12-11T09:00:00Z');

type Visit = {
  name: string;
  /** Waits for the page to show. */
  ready: (page: Page) => Promise<void>;
  /** Opens a drawer or a dialog over the page, pictured as its own visit. */
  open?: (page: Page) => Promise<void>;
} & (
  | { url: string; go?: never }
  // Reaches the page in the app, where a load would reset the role to operator.
  | { go: (page: Page) => Promise<void>; url?: never }
);

const heading = (name: string) => async (page: Page) => {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

const HOST = 'c017';
// What the alert rules say about the memory and the temperature of the host comes after the heading,
// and adds lines: a page measured before it would be pictured too short.
const hostTiles = async (page: Page) => {
  await heading(HOST)(page);
  await expect(page.getByText('warning 75 °C, critical 85 °C', { exact: true })).toBeVisible();
};
const hostCharts = async (page: Page) => {
  await heading(HOST)(page);
  await expect(page.getByText('No alert threshold to draw for this host')).toBeVisible();
  await expect(page.getByText('HostPhysicalComponentTooHot')).toBeVisible();
};
const HOST_SUB_PAGES = ['probes', 'metrics', 'jobs', 'journal', 'logs', 'console', 'inventory'];
const SETTINGS_TABS = ['general', 'pages', 'node-map', 'operations', 'data'] as const;
const PROFILE_TABS = [
  'account',
  'appearance',
  'preferences',
  'node-map',
  'saved-filters',
  'browser-data',
];

const visits: Visit[] = [
  { name: 'overview', url: '/', ready: heading('Overview') },
  ...['now', 'journal', 'planned'].map((tab) => ({
    name: `operations-${tab}`,
    url: `/operations?tab=${tab}`,
    ready: heading('Operations'),
  })),
  { name: 'hosts', url: '/hosts', ready: heading('Hosts') },
  {
    name: 'hosts-groups',
    url: '/hosts?tab=groups',
    ready: async (page) => {
      // The table, or the cards of a phone.
      await expect(
        page.locator('[aria-label="Groups"]:visible').getByText('rack_g03')
      ).toBeVisible();
    },
  },
  { name: 'host', url: `/hosts/${HOST}`, ready: hostTiles },
  ...HOST_SUB_PAGES.map((sub) => ({
    name: `host-${sub}`,
    url: `/hosts/${HOST}/${sub}`,
    ready: sub === 'metrics' ? hostCharts : heading(HOST),
  })),
  { name: 'alerts', url: '/alerts', ready: heading('Alerts') },
  {
    name: 'alert-drawer',
    url: '/alerts',
    ready: heading('Alerts'),
    open: async (page) => {
      await page.locator('[data-alert-fp]').first().click();
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  { name: 'slurm', url: '/slurm', ready: heading('Slurm') },
  { name: 'logs', url: '/logs', ready: heading('Logs') },
  {
    name: 'log-line',
    url: '/logs',
    ready: heading('Logs'),
    open: async (page) => {
      await page
        .getByRole('log', { name: 'Host logs' })
        .getByRole('button', { name: /INFO|WARN|ERROR|DEBUG/ })
        .first()
        .click();
      await expect(page.getByRole('dialog', { name: 'Log line' })).toBeVisible();
    },
  },
  ...SETTINGS_TABS.map((tab): Visit => ({
    name: `settings-${tab}`,
    go: (page) => openSettings(page, tab),
    ready: heading('Settings'),
  })),
  ...PROFILE_TABS.map((tab) => ({
    name: `profile-${tab}`,
    url: `/profile?tab=${tab}`,
    ready: heading('Profile'),
  })),
  // The empty state's title is no heading.
  {
    name: 'not-found',
    url: '/no-such-page',
    ready: async (page) => {
      await expect(page.getByText('Page not found', { exact: true })).toBeVisible();
    },
  },
];

// The app scrolls inside its shell, not the document: the viewport grows by what the shell's
// boxes hold below their fold, so that the picture shows the whole page.
async function growToContent(page: Page) {
  const extra = await page.evaluate(() => {
    let most = 0;
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  });
  const size = page.viewportSize()!;
  if (extra > 0) await page.setViewportSize({ width: size.width, height: size.height + extra });
}

// The charts leave out the time labels that would overlap, by widths recharts measures once and keeps:
// measured before the web fonts are there, in the fallback font, they pick other labels, for as long
// as the page is open. The app's entry script therefore waits for every font of the stylesheet.
async function startAppWithFonts(page: Page) {
  await page.route('**/assets/index-*.js', async (route) => {
    // Its own timeout: a stylesheet without fonts fails here, not as a page that never loads.
    await page.waitForFunction(() => document.fonts.size > 0, undefined, { timeout: 15_000 });
    await page.evaluate(() => Promise.all([...document.fonts].map((font) => font.load())));
    await route.continue();
  });
}

// The pages whose charts label a time axis: the working tree pictures them once more with web fonts
// that take a second to come, and that picture must match the base's too.
const TIME_AXES = ['overview', 'host-metrics'];
const FONT_DELAY_MS = 1000;

const runs = visits.flatMap((visit) => [
  { visit, title: visit.name, lateFonts: false },
  ...(SIDE === 'head' && TIME_AXES.includes(visit.name)
    ? [{ visit, title: `${visit.name}, fonts late`, lateFonts: true }]
    : []),
]);

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FROZEN);
  await startAppWithFonts(page);
});

for (const { visit, title, lateFonts } of runs) {
  test(title, async ({ page }) => {
    if (lateFonts) {
      await page.route('**/*.woff2', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, FONT_DELAY_MS));
        await route.continue();
      });
    }
    if (visit.go) await visit.go(page);
    else await page.goto(visit.url);
    await visit.ready(page);
    await visit.open?.(page);
    await growToContent(page);
    // On the base, writes the picture once the page holds still; on the working tree, compares
    // with it, and writes the diff picture of what differs.
    await expect(page).toHaveScreenshot(`${visit.name}.png`, { fullPage: true });
    // pixelmatch leaves out the pixels it takes for anti-aliasing, so a line or an edge moved by a
    // pixel can pass the comparison above: the bytes of one more picture of the page, taken with
    // the same options, must be the base's too.
    const raw = await page.screenshot({ fullPage: true, animations: 'disabled', caret: 'hide' });
    const file = `${RESULTS}/raw/${test.info().project.name}/${visit.name}.png`;
    if (SIDE === 'base') {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, raw);
      return;
    }
    const base = await readFile(file);
    if (!raw.equals(base)) {
      await test.info().attach('base', { body: base, contentType: 'image/png' });
      await test.info().attach('working tree', { body: raw, contentType: 'image/png' });
    }
    expect(raw.equals(base), 'pixels differ that the comparison took for anti-aliasing').toBe(true);
  });
}
