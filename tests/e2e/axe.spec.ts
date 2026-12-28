import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';

const probeSources = (page: Page) =>
  page.getByRole('region', { name: 'Where the probes come from' });

const onPhone = (page: Page) => page.viewportSize()!.width === 390;

const PAGES = [
  {
    url: '/hosts',
    // The table, and on a phone the cards in its place.
    ready: (page: Page) =>
      page
        .getByRole(onPhone(page) ? 'list' : 'table', { name: 'Hosts' })
        .getByText('c017', { exact: true }),
  },
  {
    url: '/hosts?tab=groups',
    ready: (page: Page) =>
      page.getByRole(onPhone(page) ? 'list' : 'table', { name: 'Groups' }).getByText('rack_g03'),
  },
  { url: '/hosts?group=rack_g03', ready: (page: Page) => page.getByText('16 of 488 hosts') },
  {
    url: '/hosts/g042/probes',
    ready: (page: Page) => probeSources(page).getByText('rack_g03 wins'),
  },
  { url: '/hosts/c017/probes', ready: probeSources },
  {
    // The badge of an alert, and a value above its threshold.
    url: '/hosts/mg1/metrics',
    ready: (page: Page) => page.getByText(/^(Pending|Firing) HostOutOfMemory, warning, /),
  },
  {
    url: '/alerts?tab=rules',
    ready: (page: Page) => page.getByRole('link', { name: /^Alerts of NodeDown: / }),
  },
  {
    // Its tables are cards on a phone, with a link and a button in each.
    url: '/slurm',
    ready: (page: Page) =>
      page.getByRole(onPhone(page) ? 'list' : 'table', { name: 'Out of production in Slurm' }),
  },
];

const VIEWPORTS = [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];

// A color read in the middle of a transition is neither the one before nor the one after.
test.use({ contextOptions: { reducedMotion: 'reduce' } });

for (const viewport of VIEWPORTS) {
  test.describe(`at ${viewport.width} px`, () => {
    test.use({ viewport });

    for (const theme of ['deep-blue', 'light']) {
      for (const { url, ready } of PAGES) {
        test(`axe finds nothing on ${url} in the ${theme} theme`, async ({ page }) => {
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await page.goto(url);
          await expect(ready(page)).toBeVisible();
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }
    }
  });
}
