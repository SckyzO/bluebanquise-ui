import { expect, test, type Page } from '@playwright/test';
import { openSettings, scrollWidths } from './helpers';

// Every page at 390 px (an iPhone 14), as operator then as admin: nothing scrolls sideways, nothing
// in `main` ends past the screen, and a full-page screenshot goes to test-results/phone/.
const WIDTH = 390;

test.use({ viewport: { width: WIDTH, height: 844 } });

async function setRole(page: Page, role: 'Operator' | 'Admin') {
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${role}:`) }).click();
}

/**
 * What does not fit inside `roots` at 390 px, as "tag.class (why)": a box that ends past the root's
 * edge or the screen's, and a box that clips or scrolls its own content (any overflow but visible)
 * with more inside than it shows. A box with `text-overflow: ellipsis` cuts a long name on
 * purpose. Five kinds of box may scroll sideways on their own, with all they hold: the one a
 * DataTable puts around its table (the parent of a `table`), the strip Cosmos puts around a tab
 * list (the parent of a `tablist`, when it scrolls), the host page's row of section links (the
 * `nav` named Host sections, when it scrolls), a log viewer (`role="log"`) and a code block
 * (`pre`). Everything else must hold its content.
 */
async function misfits(page: Page, roots: string): Promise<string[]> {
  return page.evaluate(
    ({ width, roots }) => {
      const isScroller = (el: Element) =>
        el.matches('[role="log"], pre') ||
        el.querySelector(':scope > table') !== null ||
        (el.querySelector(':scope > [role="tablist"]') !== null &&
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) ||
        (el.matches('nav[aria-label="Host sections"]') &&
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowX));
      const inScroller = (el: Element) => {
        for (let p = el.parentElement; p; p = p.parentElement) if (isScroller(p)) return true;
        return false;
      };
      const out: string[] = [];
      for (const root of document.querySelectorAll(roots)) {
        const edge = Math.min(root.getBoundingClientRect().right, width) + 0.5;
        for (const el of [root, ...root.querySelectorAll('*')]) {
          if (inScroller(el)) continue;
          const r = el.getBoundingClientRect();
          // Zero-size boxes and the 1 px clipped ones of screen-reader text show nothing.
          if (r.width <= 1 && r.height <= 1) continue;
          const name = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`;
          if (r.right > edge) out.push(`${name} ends at ${Math.round(r.right)}`);
          const s = getComputedStyle(el);
          if (
            !isScroller(el) &&
            s.overflowX !== 'visible' &&
            s.textOverflow !== 'ellipsis' &&
            el.scrollWidth > el.clientWidth + 1
          )
            out.push(`${name} holds ${el.scrollWidth} in ${el.clientWidth}`);
        }
      }
      return out.slice(0, 8);
    },
    { width: WIDTH, roots }
  );
}

// Make the viewport as tall as the page's content, so a full-page screenshot shows all of it.
async function growToContent(page: Page) {
  const extra = await page.evaluate(() => {
    let most = 0;
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      most = Math.max(most, el.scrollHeight - el.clientHeight);
    }
    return most;
  });
  if (extra > 0) await page.setViewportSize({ width: WIDTH, height: 844 + extra });
}

async function shoot(page: Page, role: string, name: string) {
  await growToContent(page);
  await page.screenshot({
    path: `test-results/phone/${role.toLowerCase()}-${name}.png`,
    fullPage: true,
  });
}

type Visit = {
  name: string;
  ready: (page: Page) => Promise<void>;
  open?: (page: Page) => Promise<void>;
  /** For the admin only: a page the operator cannot reach. */
  adminOnly?: boolean;
} & (
  | { url: string; go?: never }
  // Reaches the page in the app, as the admin, where a load would reset the role.
  | { go: (page: Page) => Promise<void>; url?: never }
);

const heading = (name: string) => async (page: Page) => {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

const visits: Visit[] = [
  { name: 'overview', url: '/', ready: heading('Overview') },
  { name: 'hosts', url: '/hosts', ready: heading('Hosts') },
  { name: 'hosts-node-set', url: '/hosts?nodes=c[001-004]', ready: heading('Hosts') },
  { name: 'host', url: '/hosts/c017', ready: heading('c017') },
  { name: 'host-logs', url: '/hosts/c017/logs', ready: heading('c017') },
  { name: 'host-oldpage', url: '/hosts_oldpage/c017', ready: heading('c017') },
  { name: 'slurm', url: '/slurm', ready: heading('Slurm') },
  {
    name: 'alert',
    url: '/alerts',
    ready: heading('Alerts'),
    open: async (page) => {
      await page.locator('[data-alert-fp]').first().click();
      await expect(page).toHaveURL(/alert=/);
      await expect(page.getByRole('dialog')).toBeVisible();
    },
  },
  {
    name: 'logs',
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
  ...(['general', 'pages', 'node-map', 'operations', 'data'] as const).map((tab): Visit => ({
    name: `settings-${tab}`,
    go: (page) => openSettings(page, tab),
    ready: heading('Settings'),
    adminOnly: true,
  })),
  { name: 'profile-account', url: '/profile?tab=account', ready: heading('Profile') },
  { name: 'profile-appearance', url: '/profile?tab=appearance', ready: heading('Profile') },
  { name: 'profile-preferences', url: '/profile?tab=preferences', ready: heading('Profile') },
  { name: 'profile-node-map', url: '/profile?tab=node-map', ready: heading('Profile') },
  { name: 'profile-saved-filters', url: '/profile?tab=saved-filters', ready: heading('Profile') },
  { name: 'profile-browser-data', url: '/profile?tab=browser-data', ready: heading('Profile') },
];

for (const role of ['Operator', 'Admin'] as const) {
  for (const visit of visits) {
    if (visit.adminOnly && role !== 'Admin') continue;
    test(`${visit.name} fits 390 px as ${role.toLowerCase()}`, async ({ page }) => {
      if (visit.go) {
        await visit.go(page);
        await visit.ready(page);
      } else {
        await page.goto(visit.url);
        await visit.ready(page);
        if (role === 'Admin') {
          await setRole(page, role);
          await visit.ready(page);
        }
      }
      // A drawer covers the page: the page gets its own picture first.
      if (visit.open) await shoot(page, role, `${visit.name}-list`);
      await visit.open?.(page);
      expect(await scrollWidths(page, WIDTH)).toEqual([]);
      // The drawer slides in: measure it once it has stopped.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document
                .querySelector('[role="dialog"]:not([aria-hidden="true"])')
                ?.getBoundingClientRect().right ?? 0
          )
        )
        .toBeLessThanOrEqual(WIDTH + 0.5);
      expect(await misfits(page, 'main')).toEqual([]);
      expect(await misfits(page, '[role="dialog"]:not([aria-hidden="true"])')).toEqual([]);
      await shoot(page, role, visit.name);
    });
  }
}

test('a source tile shows its summary whole at 390 px', async ({ page }) => {
  await page.goto('/');
  const tiles = page.getByRole('list', { name: 'Data sources' }).getByRole('listitem');
  await expect(tiles).toHaveCount(6);
  // The summary is clamped at two lines on a wide screen: at 390 px nothing of it is cut.
  const cutSummaries = await tiles
    .locator('p')
    .evaluateAll((ps) =>
      ps.filter((p) => p.scrollHeight > p.clientHeight).map((p) => p.textContent)
    );
  expect(cutSummaries).toEqual([]);
  // Nor is the title, with its help mark and its state, cut at the card's edge.
  const cutTitles = await tiles.evaluateAll((items) =>
    items
      .filter((li) => {
        const card = li.querySelector('[data-source-title]')!;
        return card.scrollWidth > card.clientWidth;
      })
      .map((li) => li.querySelector('[data-source-title]')!.textContent)
  );
  expect(cutTitles).toEqual([]);
});

test('the Probes badge stays on one line at 390 px', async ({ page }) => {
  await page.goto('/hosts/c017');
  const badge = page
    .getByRole('region', { name: 'Probes' })
    .getByText(/^\d+ of \d+ (failed|passed)$/);
  await expect(badge).toBeVisible();
  // One line of the badge is under 26 px high; two lines are over 40.
  const box = await badge.boundingBox();
  expect(box!.height).toBeLessThan(26);
});

test('Recent actions puts its description under its title at 390 px', async ({ page }) => {
  await page.goto('/');
  const title = page.getByRole('heading', { name: 'Recent actions', level: 2 });
  const sub = page.getByText('Jobs of the Supervision, Operation and Slurm packs');
  await expect(sub).toBeVisible();
  const [t, s] = [await title.boundingBox(), await sub.boundingBox()];
  expect(s!.y).toBeGreaterThanOrEqual(t!.y + t!.height - 1);
});

test('the Cluster map layer control fits the card at 390 px', async ({ page }) => {
  await page.goto('/');
  // A phone gets a menu: the segmented control of a wide screen is cut at that width.
  const control = page.getByRole('combobox', { name: 'Map layer' });
  await expect(control).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Map layer' })).toHaveCount(0);
  const card = page.getByRole('region', { name: 'Cluster map' });
  const [c, k] = [await control.boundingBox(), await card.boundingBox()];
  expect(c!.x + c!.width).toBeLessThanOrEqual(k!.x + k!.width);
  await control.selectOption({ label: 'Alerts' });
  await expect(page.getByText('Firing alerts from Alertmanager, by host')).toBeVisible();
});

test('Profile is padded once at 390 px, its title where the title of Alerts is', async ({
  page,
}) => {
  // Alerts sits in the shell's padding only: a second container around Profile would pad it again.
  const titleX = async (url: string, name: string) => {
    await page.goto(url);
    const title = page.getByRole('heading', { name, level: 1 });
    await expect(title).toBeVisible();
    return (await title.boundingBox())!.x;
  };
  const alerts = await titleX('/alerts', 'Alerts');
  expect(await titleX('/profile', 'Profile')).toBe(alerts);
});

test('Settings is padded once at 390 px, its title where the title of Alerts is', async ({
  page,
}) => {
  await page.goto('/alerts');
  const alerts = (await page.getByRole('heading', { name: 'Alerts', level: 1 }).boundingBox())!.x;
  await openSettings(page, 'general');
  const title = page.getByRole('heading', { name: 'Settings', level: 1 });
  expect((await title.boundingBox())!.x).toBe(alerts);
});
