// The pages `make test-screens` compares: one picture of each, per project of
// tests/screens/playwright.config.ts, taken the same way on the base and on the working tree.
import { expect, test, type Page } from '@playwright/test';
import { openSettings } from '../e2e/helpers';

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
  { name: 'host', url: `/hosts/${HOST}`, ready: heading(HOST) },
  ...HOST_SUB_PAGES.map((sub) => ({
    name: `host-${sub}`,
    url: `/hosts/${HOST}/${sub}`,
    ready: heading(HOST),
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

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FROZEN);
});

for (const visit of visits) {
  test(visit.name, async ({ page }) => {
    if (visit.go) await visit.go(page);
    else await page.goto(visit.url);
    await visit.ready(page);
    await visit.open?.(page);
    await growToContent(page);
    await expect(page).toHaveScreenshot(`${visit.name}.png`, { fullPage: true });
  });
}
