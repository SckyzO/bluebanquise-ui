import { expect, test, type Page } from '@playwright/test';

// Every page at 390 px (an iPhone 14), as operator then as admin: nothing scrolls sideways, nothing
// in `main` ends past the screen, and a full-page screenshot goes to test-results/phone/.
const WIDTH = 390;

test.use({ viewport: { width: WIDTH, height: 844 } });

async function setRole(page: Page, role: 'Operator' | 'Admin') {
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: new RegExp(`^${role}:`) }).click();
}

/** The elements of `main` that end past the right edge, as "tag.class (right edge)". */
async function overflowing(page: Page): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = [];
    for (const el of document.querySelectorAll('main *')) {
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      // Content that scrolls inside its own box (a table, a log viewer) is clipped by an ancestor.
      let clipped = false;
      for (let p = el.parentElement; p && p.tagName !== 'MAIN'; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o !== 'visible' && p.getBoundingClientRect().right <= width + 0.5) {
          clipped = true;
          break;
        }
      }
      if (!clipped && r.right > width + 0.5) {
        out.push(
          `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (${Math.round(r.right)})`
        );
      }
    }
    return out.slice(0, 8);
  }, WIDTH);
}

// The app scrolls inside the shell, not the document, so the document's own width proves nothing:
// the document and every ancestor of `main` that scrolls must be at most 390 px wide inside.
async function scrollWidths(page: Page): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > width) out.push(`html (${root.scrollWidth})`);
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      if (el.scrollWidth > width) out.push(`${el.tagName.toLowerCase()} (${el.scrollWidth})`);
    }
    return out;
  }, WIDTH);
}

// An open drawer is not inside `main`: nothing in it may end past the drawer's own edge, or past the screen.
async function outsideDialog(page: Page): Promise<string[]> {
  return page.evaluate((width) => {
    const out: string[] = [];
    // The closed drawers (the sidebar's, the bell's) stay in the page, off screen and inert.
    for (const dialog of document.querySelectorAll('[role="dialog"]:not(.pointer-events-none)')) {
      const edge = Math.min(dialog.getBoundingClientRect().right, width) + 0.5;
      for (const el of dialog.querySelectorAll('*')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.right <= edge) continue;
        // A box that scrolls inside itself (a code block) clips what is past its edge.
        let clipped = false;
        for (let p = el.parentElement; p && p !== dialog; p = p.parentElement) {
          if (
            getComputedStyle(p).overflowX !== 'visible' &&
            p.getBoundingClientRect().right <= edge
          )
            clipped = true;
        }
        if (!clipped)
          out.push(
            `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} (${Math.round(r.right)})`
          );
      }
    }
    return out.slice(0, 8);
  }, WIDTH);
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

type Visit = {
  name: string;
  url: string;
  ready: (page: Page) => Promise<void>;
  open?: (page: Page) => Promise<void>;
};

const heading = (name: string) => async (page: Page) => {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

const visits: Visit[] = [
  { name: 'overview', url: '/', ready: heading('Overview') },
  { name: 'hosts', url: '/hosts', ready: heading('Hosts') },
  { name: 'hosts-node-set', url: '/hosts?nodes=c[001-004]', ready: heading('Hosts') },
  { name: 'host', url: '/hosts/c017', ready: heading('c017') },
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
  {
    name: 'settings-configuration',
    url: '/settings?tab=configuration',
    ready: heading('Settings'),
  },
  { name: 'settings-preferences', url: '/settings?tab=preferences', ready: heading('Settings') },
];

for (const role of ['Operator', 'Admin'] as const) {
  for (const visit of visits) {
    test(`${visit.name} fits 390 px as ${role.toLowerCase()}`, async ({ page }) => {
      await page.goto(visit.url);
      await visit.ready(page);
      if (role === 'Admin') {
        await setRole(page, role);
        await visit.ready(page);
      }
      await visit.open?.(page);
      expect(await scrollWidths(page)).toEqual([]);
      // The drawer slides in: measure it once it has stopped.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document
                .querySelector('[role="dialog"]:not(.pointer-events-none)')
                ?.getBoundingClientRect().right ?? 0
          )
        )
        .toBeLessThanOrEqual(WIDTH + 0.5);
      expect(await outsideDialog(page)).toEqual([]);
      expect(await overflowing(page)).toEqual([]);
      await growToContent(page);
      await page.screenshot({
        path: `test-results/phone/${role.toLowerCase()}-${visit.name}.png`,
        fullPage: true,
      });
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
        const card = li.querySelector('.font-semibold')!;
        return card.scrollWidth > card.clientWidth;
      })
      .map((li) => li.querySelector('.font-semibold')!.textContent)
  );
  expect(cutTitles).toEqual([]);
});

test('the Probes badge stays on one line at 390 px', async ({ page }) => {
  await page.goto('/hosts/c017');
  const badge = page.getByRole('region', { name: 'Probes' }).getByText(/^(\d+ failed|All passed)$/);
  await expect(badge).toBeVisible();
  // One line of text is under 20 px high.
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
  const card = page
    .getByRole('heading', { name: 'Cluster map', level: 2 })
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")][1]');
  const [c, k] = [await control.boundingBox(), await card.boundingBox()];
  expect(c!.x + c!.width).toBeLessThanOrEqual(k!.x + k!.width);
  await control.selectOption({ label: 'Alerts' });
  await expect(page.getByText('Firing alerts from Alertmanager, by host')).toBeVisible();
});
