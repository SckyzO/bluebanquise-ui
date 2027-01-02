import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import {
  bootFromNetwork,
  openAtSize,
  openNews,
  openSettings,
  openStorm,
  SETTINGS_TAB_LABELS,
  switchRole,
} from './helpers';

const probeSources = (page: Page) =>
  page.getByRole('region', { name: 'Where the probes come from' });

const onPhone = (page: Page) => page.viewportSize()!.width === 390;

/** The list of the Overview: the table, and on a phone the cards in its place. */
const needs = (page: Page) =>
  page
    .getByRole(onPhone(page) ? 'list' : 'table', { name: 'What needs someone' })
    .getByText('svc4', { exact: true });

/** A line of a log viewer, whose frame is there before its lines. The hidden ones only measure. */
const logLine = (page: Page) =>
  page.getByRole('log').locator(':scope > div:not([aria-hidden]) > [data-index]').first();

/** A part of a page, by its title. */
const part = (name: string) => (page: Page) => page.getByRole('region', { name, exact: true });

/** The tabs of Profile that show the same to everyone, each with a part of it. */
const PROFILE = {
  account: 'Account',
  appearance: 'Appearance',
  preferences: 'Keyboard',
  'node-map': 'Node map style',
  'browser-data': 'Browser data',
};

const PAGES: { url: string; ready: (page: Page) => Locator; at?: string }[] = [
  { url: '/', ready: needs },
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
  {
    url: '/operations?tab=journal',
    ready: (page: Page) =>
      page
        .getByRole(onPhone(page) ? 'list' : 'table', { name: 'Journal' })
        .getByText('c098')
        .first(),
  },
  {
    url: '/operations?tab=planned',
    // A Friday: the plans start the next day, and on a Sunday the calendar of the week has none.
    at: '2026-12-11T09:00:00Z',
    // The calendar, and on a phone the list in its place.
    ready: (page: Page) =>
      (onPhone(page)
        ? page.getByRole('list', { name: 'Next 7 days' })
        : page.getByRole('group', { name: /^Schedule for/ })
      ).getByRole('button', { name: /^rack r02 firmware/ }),
  },
  {
    url: '/hosts?tab=racks',
    ready: (page: Page) =>
      page.getByRole(onPhone(page) ? 'list' : 'table', { name: 'Racks' }).getByText('g03'),
  },
  { url: '/hosts/c017', ready: (page: Page) => page.getByRole('list', { name: 'Steps' }) },
  { url: '/hosts/g042/gpus', ready: (page: Page) => page.getByText('warn above 85 °C') },
  {
    url: '/hosts/c004/jobs',
    ready: (page: Page) =>
      page.getByRole(onPhone(page) ? 'list' : 'table', { name: 'Jobs on this host' }),
  },
  {
    url: '/hosts/c017/journal',
    ready: (page: Page) => page.getByRole('list', { name: 'Journal of c017' }),
  },
  { url: '/hosts/c017/logs', ready: logLine },
  {
    url: '/hosts/c017/console',
    ready: (page: Page) => page.getByRole('log').getByText('log opened at'),
  },
  { url: '/hosts/c017/inventory', ready: part('Drift') },
  {
    url: '/alerts',
    ready: (page: Page) => page.getByRole('button', { name: /^BlueBanquiseHostError on c017: / }),
  },
  { url: '/logs', ready: logLine },
  ...Object.entries(PROFILE).map(([tab, name]) => ({
    url: `/profile?tab=${tab}`,
    ready: part(name),
  })),
  { url: '/nowhere', ready: (page: Page) => page.getByText('This page does not exist.') },
];

/** The two ends of the sizes, with what the map of each page draws there. */
const SIZED: {
  size: 'Small' | 'Large';
  url: string;
  /** The view of the nodes to choose first. */
  view?: string;
  /** The view of the map to choose first. */
  mapView?: string;
  map: string;
  mark: RegExp;
}[] = [
  { size: 'Small', url: '/', map: 'Hosts', mark: /^c01, / },
  { size: 'Small', url: '/slurm', view: 'Table', map: 'Nodes', mark: /^(Drain…|Resume) c01$/ },
  { size: 'Small', url: '/slurm', view: 'Tiles', map: 'Nodes', mark: /^c01, / },
  { size: 'Small', url: '/slurm', view: 'Map', map: 'Node map', mark: /^c01, / },
  { size: 'Large', url: '/', map: 'Cluster map', mark: /^r202, / },
  {
    size: 'Large',
    url: '/',
    mapView: 'Dots',
    map: 'Cluster map',
    mark: /^rack r202, whole, error$/,
  },
  { size: 'Large', url: '/slurm', map: 'Node map', mark: /^r202, / },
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
      for (const { url, ready, at } of PAGES) {
        test(`axe finds nothing on ${url} in the ${theme} theme`, async ({ page }) => {
          if (at !== undefined) await page.clock.install({ time: new Date(at) });
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await page.goto(url);
          await expect(ready(page)).toBeVisible();
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      test(`axe finds nothing on the Overview of a viewer in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/');
        await expect(needs(page)).toBeVisible();
        await switchRole(page, 'Viewer');
        await expect(page.getByRole('heading', { name: 'What happened', exact: true })).toHaveCount(
          0
        );
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      test(`axe finds nothing on the list of what is new in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/');
        await openNews(page);
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      for (const [news, what] of [
        ['banner', 'the banner of what is new'],
        ['bell', 'what is new in the bell'],
      ] as const) {
        test(`axe finds nothing on ${what} in the ${theme} theme`, async ({ page }) => {
          await page.addInitScript(
            ([theme, news]) => {
              localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
              localStorage.setItem('bbui.preferences', JSON.stringify({ version: 1, news }));
            },
            [theme, news] as const
          );
          await page.goto('/');
          if (news === 'bell') await page.getByRole('button', { name: /^Notifications/ }).click();
          const place = page.getByRole('region', { name: /^(What is new|Since your visit)$/ });
          await expect(place).toContainText('login3');
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      test(`axe finds nothing on the services, all well then with one down, in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/?director=1');
        const services = page.getByRole('dialog', { name: 'Services' });
        const marks = services.getByRole('img', { name: /last/ });
        // The last 24 hours stay in the window while Prometheus is down.
        await page.getByRole('button', { name: '6 services OK' }).click();
        await expect(marks).toHaveCount(3);
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
        await page.keyboard.press('Escape');
        const director = page.getByRole('region', { name: 'Director' });
        await director.getByRole('button', { name: 'Stop Prometheus' }).click();
        await director.getByRole('button', { name: 'Close', exact: true }).click();
        await expect(page.getByText('Prometheus has not answered')).toBeVisible();
        await page.getByRole('button', { name: '5 of 6 services OK' }).click();
        await expect(services.getByRole('img', { name: /^Down in 1 of the last/ })).toBeVisible();
        await expect(marks).toHaveCount(3);
        expect(await axeViolations(page)).toEqual([]);
      });

      for (const start of [false, true]) {
        const what = start ? 'the question that starts it' : 'its panel';
        test(`axe finds nothing on a plan that did not start, with ${what}, in the ${theme} theme`, async ({
          page,
        }) => {
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await page.goto('/operations?tab=planned&director=1');
          const director = page.getByRole('region', { name: 'Director' });
          await director.getByRole('button', { name: 'Missed plan' }).click();
          await director.getByRole('button', { name: 'Start', exact: true }).click();
          await director.getByRole('button', { name: 'Close', exact: true }).click();
          await expect(page.getByText('rack r02 firmware did not start')).toBeVisible();
          expect(await axeViolations(page)).toEqual([]);
          await page.getByRole('button', { name: start ? 'Start now…' : 'Open the plan' }).click();
          await expect(page.getByRole(start ? 'alertdialog' : 'dialog')).toBeVisible();
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      for (const tab of Object.keys(SETTINGS_TAB_LABELS) as (keyof typeof SETTINGS_TAB_LABELS)[]) {
        test(`axe finds nothing on Settings, ${tab}, in the ${theme} theme`, async ({ page }) => {
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await openSettings(page, tab);
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      test(`axe finds nothing on the open help of a section in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await openSettings(page, 'general');
        await page.getByRole('button', { name: 'Help, Services' }).click();
        await expect(page.getByRole('dialog', { name: 'Help, Services' })).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      test(`axe finds nothing on the saved filters in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          const filter = { id: '1', page: 'alerts', name: 'Disk', search: 'q=disk', createdAt: 1 };
          const preferences = { version: 1, savedFilters: [filter] };
          localStorage.setItem('bbui.preferences', JSON.stringify(preferences));
        }, theme);
        await page.goto('/profile?tab=saved-filters');
        await expect(page.getByRole('button', { name: 'Rename Disk' })).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      test(`axe finds nothing on the panel of an alert in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/alerts');
        await page.getByRole('button', { name: /^BlueBanquiseHostError on c017: / }).click();
        await expect(page.getByRole('dialog')).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      test(`axe finds nothing on the open tooltip of a chart in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/');
        await expect(needs(page)).toBeVisible();
        const words = /^Prometheus expression: /;
        await page.getByRole('button', { name: words }).first().focus();
        const tooltip = page.getByRole('tooltip').getByText(words);
        await expect(tooltip).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
        // Still open: the scan has read it.
        await expect(tooltip).toBeVisible();
      });

      test(`axe finds nothing on the open menu of a host in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/hosts/c017');
        await page.getByRole('button', { name: /^Actions/ }).click();
        await expect(page.getByRole('menuitem').first()).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      if (viewport.width === 390) {
        test(`axe finds nothing on a tile with its numbers open in the ${theme} theme`, async ({
          page,
        }) => {
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await page.goto('/');
          await expect(needs(page)).toBeVisible();
          const arrow = page.getByRole('button', { name: 'Numbers of Compute in production' });
          await arrow.click();
          await expect(arrow).toHaveAttribute('aria-expanded', 'true');
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      for (const { size, url, view, mapView, map, mark } of SIZED) {
        const chosen = view ?? mapView;
        const shown = chosen === undefined ? url : `${url}, ${chosen},`;
        test(`axe finds nothing on ${shown} at the ${size} size in the ${theme} theme`, async ({
          page,
        }) => {
          // The large cluster takes a worker some seconds, and axe reads all of it.
          test.setTimeout(90_000);
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await openAtSize(page, size, url);
          if (view !== undefined) {
            const views = page.getByRole('radiogroup', { name: 'Nodes view' });
            await views.getByRole('radio', { name: view }).click();
          }
          const region = page.getByRole('region', { name: map, exact: true });
          if (mapView !== undefined) {
            const views = region.getByRole('radiogroup', { name: 'Map view' });
            await views.getByRole('radio', { name: mapView }).click();
          }
          await expect(region.getByLabel(mark).first()).toBeVisible();
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      for (const by of ['By name', 'By cause']) {
        test(`axe finds nothing on a storm of alerts, ${by}, in the ${theme} theme`, async ({
          page,
        }) => {
          // As above: that cluster takes some seconds.
          test.setTimeout(90_000);
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await openStorm(page);
          await page.getByRole('radio', { name: by, exact: true }).click();
          const group = by === 'By name' ? 'NodeDown' : 'Rack r202 is down';
          await page.locator(`[data-group="${group}"]`).click();
          await expect(page.getByRole('button', { name: 'Silence rack r202 2 h' })).toBeVisible();
          await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
          expect(await axeViolations(page)).toEqual([]);
        });
      }

      // The bar with all it can hold: the search hides one of the two hosts.
      test(`axe finds nothing on /hosts with hosts selected in the ${theme} theme`, async ({
        page,
      }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/hosts');
        for (const host of ['c017', 'c330']) {
          // Its label: the box that Cosmos draws lies over the input.
          await page
            .getByRole('checkbox', { name: `Select row ${host}` })
            .locator('xpath=..')
            .click();
        }
        await page.getByRole('textbox', { name: /^Search the/ }).fill('c017');
        const bar = page.locator('[data-selection-bar]');
        await expect(bar.getByText('2 selected')).toBeVisible();
        await expect(bar.getByText('1 not in this list')).toBeVisible();
        await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
        expect(await axeViolations(page)).toEqual([]);
      });

      test(`axe finds nothing on the result of a job in the ${theme} theme`, async ({ page }) => {
        await page.addInitScript((theme) => {
          localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
        }, theme);
        await page.goto('/hosts');
        await bootFromNetwork(page, 'c[328-330]');
        await page.getByRole('button', { name: /^Notifications/ }).click();
        await page.getByRole('button', { name: /Next boot: network \(PXE\) failed/ }).click();
        const result = page.getByRole('dialog', { name: /: 1 of 3 nodes failed$/ });
        await result.getByRole('button', { name: 'Show the 2' }).click();
        await expect(result.getByText('c[328-329]')).toBeVisible();
        expect(await axeViolations(page)).toEqual([]);
      });

      // In a list of the page, and over the panel of an issue, which covers the user menu.
      for (const url of ['/hosts/c098/journal', '/operations?q=c098']) {
        test(`axe finds nothing on Remove text… of ${url} in the ${theme} theme`, async ({
          page,
        }) => {
          await page.addInitScript((theme) => {
            localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
          }, theme);
          await page.goto(url);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          await switchRole(page, 'Admin');
          if (url.startsWith('/operations')) {
            await page
              .getByText(/^Slurm: drained/)
              .locator('visible=true')
              .first()
              .click();
            await expect(page.getByRole('heading', { name: 'Thread' })).toBeVisible();
          }
          await page.getByRole('button', { name: /^More on the note by mlefevre, / }).click();
          const item = page.getByRole('menuitem', { name: 'Remove text…' });
          await expect(item).toBeVisible();
          expect(await axeViolations(page)).toEqual([]);
          await item.click();
          await expect(
            page.getByRole('dialog', { name: 'Remove the text of this note' })
          ).toBeVisible();
          expect(await axeViolations(page)).toEqual([]);
        });
      }
    }
  });
}
