import { expect, test, type Locator, type Page } from '@playwright/test';

// Layout checks, shared by the pages that fill or balance their columns. The reference width is
// 1 600 px; the two-column fills apply from `xl` (1 280 px) up.

// A panel is the card holding the heading `name`. Cosmos `Card` takes no aria props, so its root
// is found from the heading as the nearest ancestor with the `rounded-2xl` outline: this helper
// is the one place that knows that class.
function panel(page: Page, name: string): Locator {
  return page
    .getByRole('heading', { name, exact: true })
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")][1]');
}

async function box(locator: Locator, what: string) {
  const b = await locator.boundingBox();
  if (!b) throw new Error(`No box for ${what}`);
  return b;
}

/** The bottom edge, in px, of each card, found by the heading it holds. */
export async function bottoms(page: Page, names: string[]): Promise<number[]> {
  return Promise.all(
    names.map(async (name) => {
      await expect(panel(page, name), `the card "${name}"`).toHaveCount(1);
      const b = await box(panel(page, name), `"${name}"`);
      return b.y + b.height;
    })
  );
}

// How far, in px, the lowest line of text under `l` sits below its bottom edge.
function textBelow(l: Locator) {
  return l.evaluate((el) => {
    const bottom = el.getBoundingClientRect().bottom;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    let lowest = 0;
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!n.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      lowest = Math.max(lowest, range.getBoundingClientRect().bottom);
    }
    return lowest - bottom;
  });
}

async function setViewer(page: Page) {
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Viewer:/ }).click();
}

test.describe('overview at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('overview columns end together, operator and viewer', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
    const [power, activity] = await bottoms(page, ['Cluster power', 'Activity']);
    expect(Math.abs(power - activity)).toBeLessThanOrEqual(1);

    await setViewer(page);
    await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toHaveCount(0);
    const [powerViewer, alerts] = await bottoms(page, ['Cluster power', 'Firing alerts']);
    expect(Math.abs(powerViewer - alerts)).toBeLessThanOrEqual(1);
  });

  test('small map groups share one line', async ({ page }) => {
    await page.goto('/');
    const names = ['fn_management', 'fn_login', 'fn_storage', 'fn_service'];
    const tops: number[] = [];
    for (const id of names) {
      // A group is a list named by its id, under its line; its parent is the group's box.
      const group = page.getByRole('list', { name: id, exact: true }).locator('xpath=..');
      await expect(group).toBeVisible();
      tops.push((await box(group, id)).y);
    }
    expect(new Set(tops.map(Math.round)).size).toBe(1);
  });

  test('an empty tile footer is as tall as one with a button', async ({ page }) => {
    await page.goto('/');
    // A viewer gets no button in the Slurm tile. The footer is the last box of the tile's card.
    await setViewer(page);
    const tiles = page.getByRole('list', { name: 'Data sources' }).getByRole('listitem');
    const footer = (name: string) =>
      tiles.filter({ hasText: name }).locator(':scope > * > :last-child');
    await expect(
      tiles.filter({ hasText: 'Slurm' }).getByRole('button', { name: 'Slurm', exact: true })
    ).toHaveCount(0);
    const empty = await box(footer('Slurm'), 'the Slurm footer');
    const filled = await box(footer('Supervision'), 'the Supervision footer');
    expect(Math.abs(empty.height - filled.height)).toBeLessThanOrEqual(0.5);
  });
});

// Tailwind's xl is 1 280 px: 1 279 is the edge where the columns are most likely to overlap.
test('just below xl the overview flows, with no overlap and nothing clipped', async ({ page }) => {
  await page.setViewportSize({ width: 1279, height: 900 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toBeVisible();
  const names = ['Cluster map', 'Cluster power', 'Firing alerts', 'Activity'];
  const cards = names.map((n) => panel(page, n));
  for (const [i, n] of names.entries()) await expect(cards[i], n).toHaveCount(1);

  const boxes = await Promise.all(cards.map((c, i) => box(c, names[i])));
  for (const [i, a] of boxes.entries()) {
    for (const [j, b] of boxes.slice(i + 1).entries()) {
      const apart =
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1 ||
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1;
      expect(apart, `"${names[i]}" and "${names[i + 1 + j]}" must not overlap`).toBe(true);
    }
  }

  // A card clips, and a region scrolls, what falls under its bottom edge. `scrollHeight` is not
  // the test: the feed lists keep an empty 32 px under their last item (`pb-8` and a `-mb-8` that
  // does not cancel it), so look at the text itself: the lowest line of text must sit inside the
  // box. Below xl the regions grow with the page, so none has a row to scroll to.
  for (const [i, c] of cards.entries()) {
    expect(await textBelow(c), `${names[i]}: px of text under the card`).toBeLessThanOrEqual(1);
  }
  const regionFits = async (label: string) => {
    const region = page.getByRole('region', { name: label, exact: true });
    await expect(region).toHaveCount(1);
    expect(await textBelow(region), `${label}: px of text under the region`).toBeLessThanOrEqual(1);
  };
  await regionFits('Activity, scrollable');

  // The viewer's Firing alerts card is the filled one: its list grows with the page too.
  await setViewer(page);
  await expect(page.getByRole('heading', { name: 'Activity', exact: true })).toHaveCount(0);
  await regionFits('Firing alerts, scrollable');
});

// A scroll region is a tab stop only while it has something to scroll, so the keyboard can scroll
// it. Below xl it grows with the page and scrolls nothing; from xl it holds its column's height.
test('a scroll region is a tab stop only where it scrolls', async ({ page }) => {
  await page.setViewportSize({ width: 1279, height: 900 });
  await page.goto('/');
  const activity = page.getByRole('region', { name: 'Activity, scrollable', exact: true });
  await expect(activity).toBeVisible();
  await expect(activity).not.toHaveAttribute('tabindex');

  await page.setViewportSize({ width: 1600, height: 1000 });
  expect(await textBelow(activity), 'px of Activity text under the region').toBeGreaterThan(1);
  await expect(activity).toHaveAttribute('tabindex', '0');

  await page.setViewportSize({ width: 1279, height: 900 });
  await page.goto('/hosts_oldpage/c330');
  for (const label of ['Alerts, scrollable', 'Events, scrollable']) {
    const region = page.getByRole('region', { name: label, exact: true });
    await expect(region).toBeVisible();
    await expect(region, label).not.toHaveAttribute('tabindex');
  }
});

// How many lines the text of `l` takes.
function lineCount(l: Locator) {
  return l.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
  });
}

// Where the Probes column has room, a probe name keeps one line: `nameWidth` gives it 14 rem,
// Cosmos's default being 10. g001 runs the drift check, "Matches the inventory", the longest
// label of the seed.
test.describe('host page at 1 920 px', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('the longest check label keeps one line', async ({ page }) => {
    await page.goto('/hosts_oldpage/g001');
    const name = panel(page, 'Probes').getByText('Matches the inventory', { exact: true });
    await expect(name).toBeVisible();
    expect(await lineCount(name)).toBe(1);
  });
});

// c211 is in maintenance, the widest badge of the seed: in a narrow column the title line wraps
// between its parts, never inside the time of the last probe pass.
for (const width of [1280, 390]) {
  test(`at ${width} px the Supervision tile's time keeps one line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/hosts_oldpage/c211');
    const tile = page.getByRole('list', { name: 'States by source' }).getByRole('listitem').first();
    await expect(tile).toContainText('Supervision');
    const time = tile.locator('time');
    await expect(time).toHaveCount(1);
    expect(await lineCount(time)).toBe(1);
  });
}

// At 1 440 px the Probes panel is a column of about 46 rem: Cosmos 0.13 lays each check on two
// lines there (77 px with its padding), where 0.12 stacked its five parts (145 px).
test.describe('host page at 1 440 px', () => {
  test.use({ viewport: { width: 1440, height: 1000 } });

  test('a check of the Probes panel takes two lines, not five', async ({ page }) => {
    await page.goto('/hosts_oldpage/g001');
    const name = panel(page, 'Probes').getByText('Matches the inventory', { exact: true });
    await expect(name).toBeVisible();
    const row = name.locator('xpath=ancestor::li[1]');
    const { height } = await box(row, 'the check row');
    const line = await name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect(height).toBeLessThan(line * 4.5);
  });
});

test.describe('host page at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  for (const host of ['c145', 'mg1', 'login1']) {
    test(`host page rows end together on ${host}`, async ({ page }) => {
      await page.goto(`/hosts_oldpage/${host}`);
      await expect(page.getByRole('heading', { name: 'Probes', exact: true })).toBeVisible();
      for (const [a, b] of [
        ['Probes', 'Inventory'],
        ['Metrics', 'Events'],
        ['Actions', 'Drift'],
      ]) {
        const [x, y] = await bottoms(page, [a, b]);
        expect(Math.abs(x - y), `${a} and ${b} end together`).toBeLessThanOrEqual(1);
      }
    });
  }

  // c330 has two alerts (BlueBanquiseHostError and NodeBMCUnreachable): the most the seed gives a
  // host that is not down.
  test('on a host with several alerts the first row still ends with Inventory', async ({
    page,
  }) => {
    await page.goto('/hosts_oldpage/c330');
    await expect(page.getByRole('heading', { name: 'Probes', exact: true })).toBeVisible();
    const [probes, inventory] = await bottoms(page, ['Probes', 'Inventory']);
    expect(Math.abs(probes - inventory)).toBeLessThanOrEqual(1);
    expect(await textBelow(panel(page, 'Inventory'))).toBeLessThanOrEqual(1);
    await expect(page.getByRole('region', { name: 'Alerts, scrollable' })).toHaveCount(1);
  });
});

test('just below xl the host page flows, with no overlap and nothing clipped', async ({ page }) => {
  await page.setViewportSize({ width: 1279, height: 900 });
  await page.goto('/hosts_oldpage/c330');
  await expect(page.getByRole('heading', { name: 'Probes', exact: true })).toBeVisible();
  const names = ['Probes', 'Alerts', 'Inventory', 'Metrics', 'Events', 'Actions', 'Drift'];
  const cards = names.map((n) => panel(page, n));
  for (const [i, n] of names.entries()) await expect(cards[i], n).toHaveCount(1);
  const boxes = await Promise.all(cards.map((c, i) => box(c, names[i])));
  for (const [i, a] of boxes.entries()) {
    for (const [j, b] of boxes.slice(i + 1).entries()) {
      const apart =
        a.y + a.height <= b.y + 1 ||
        b.y + b.height <= a.y + 1 ||
        a.x + a.width <= b.x + 1 ||
        b.x + b.width <= a.x + 1;
      expect(apart, `"${names[i]}" and "${names[i + 1 + j]}" must not overlap`).toBe(true);
    }
  }
  for (const [i, c] of cards.entries()) {
    expect(await textBelow(c), `${names[i]}: px of text under the card`).toBeLessThanOrEqual(1);
  }
  for (const label of ['Alerts, scrollable', 'Events, scrollable']) {
    const region = page.getByRole('region', { name: label, exact: true });
    await expect(region).toHaveCount(1);
    expect(await textBelow(region), `${label}: px of text under the region`).toBeLessThanOrEqual(1);
  }
});

test.describe('slurm page at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('slurm map and form end together', async ({ page }) => {
    await page.goto('/slurm');
    await expect(page.getByRole('heading', { name: 'Drain or resume', exact: true })).toBeVisible();
    const [map, form] = await bottoms(page, ['Node map', 'Drain or resume']);
    expect(Math.abs(map - form)).toBeLessThanOrEqual(1);
  });
});

test.describe('slurm partitions at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('cards of a row end together, and the table bar fills its column', async ({ page }) => {
    await page.goto('/slurm');
    const panelBox = await box(panel(page, 'Partitions'), 'Partitions');
    const bar = page.getByRole('table', { name: 'Partitions' }).getByRole('img').first();
    await expect(bar).toBeVisible();
    const barWidth = (await box(bar, 'the first state bar')).width;
    expect(barWidth, 'the bar fills its column').toBeGreaterThanOrEqual(200);
    expect(barWidth).toBeLessThanOrEqual(panelBox.width / 3);

    await page.getByRole('radio', { name: 'Cards' }).click();
    const cards = page.getByRole('region', { name: /^Partition / });
    await expect(cards).toHaveCount(6);
    // The region is the grid cell; the card is its only child, the box that is drawn.
    const card = (i: number) => cards.nth(i).locator('xpath=./*[1]');
    const first = await box(card(0), 'the first card');
    const row: number[] = [];
    for (let i = 0; i < 6; i++) {
      const b = await box(card(i), `card ${i}`);
      if (Math.abs(b.y - first.y) <= 1) row.push(b.y + b.height);
    }
    expect(row.length).toBeGreaterThan(1);
    expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(1);
  });
});

test('6 hours on Overview carries to a host page and shows the generated-history note', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByLabel('Time range').selectOption('6h');
  await expect(page.getByText(/Sum of the BMC readings in Prometheus, last 6 hours/)).toBeVisible();
  // The three tiles carry the note too: the chart's is the last one on the page.
  const note = page
    .getByRole('button', { name: /Before \d\d:\d\d: generated history \(demo\)$/ })
    .last();
  await expect(note).toBeVisible();
  // The map leads to the host page in the same session: the pick comes along, and the page writes it into its URL.
  await page.getByRole('button', { name: /^c017,/ }).click();
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Time range')).toHaveValue('6h');
  // The charts with axes are the Metrics page's: the Overview's tiles have none.
  await page
    .getByRole('navigation', { name: 'Host sections' })
    .getByRole('link', { name: 'Metrics' })
    .click();
  const metrics = page.getByRole('region', { name: 'Metrics', exact: true });
  await expect(
    metrics.getByText('Prometheus, last 6 hours · min, average and max over the range')
  ).toBeVisible();
  await expect(metrics.getByRole('button', { name: /generated history/ })).toBeVisible();
  const load = metrics.getByLabel('Load (1 min), last 6 hours');
  await expect(load.getByText(/^\d\d:\d\d$/).first()).toBeVisible();
});

test.describe('alerts at phone width', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('no card reaches past the screen', async ({ page }) => {
    await page.goto('/alerts');
    await expect(page.getByRole('heading', { name: 'Alerts', level: 1 })).toBeVisible();
    // Every element of main whose right edge is past the viewport, outside a scroll box.
    const past = await page.locator('main').evaluate((main) => {
      const scrolls = (el: Element) => /(auto|scroll)/.test(getComputedStyle(el).overflowX);
      return [...main.querySelectorAll('*')]
        .filter((el) => {
          for (let p = el.parentElement; p && p !== main; p = p.parentElement) {
            if (scrolls(p)) return false;
          }
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.right > window.innerWidth + 1;
        })
        .map((el) => el.tagName.toLowerCase() + '.' + String(el.className).slice(0, 40));
    });
    expect(past).toEqual([]);
  });
});

// The KPI tiles: those of the Overview and of the Slurm page. The grid is the parent of the cell
// of the first tile; the tiles are the children of the cells.
const KPI_PAGES = [
  { path: '/', label: 'GPU allocated', first: 'Hosts OK' },
  { path: '/slurm', label: 'GPUs allocated', first: 'In production' },
] as const;

async function kpiGrid(page: Page, path: string, label: string, first: string) {
  await page.goto(path);
  await expect(page.getByText(label, { exact: true })).toBeVisible();
  const cell = page
    .getByText(first, { exact: true })
    .first()
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " grid ")][1]');
  const grid = cell.locator('xpath=..');
  const cards = grid.locator(':scope > *');
  expect(await cards.count()).toBe(5);
  return { grid, cards };
}

// The top of the value of each card: the text with the largest font in it.
function valueTops(cards: Locator) {
  return cards.evaluateAll((els) =>
    els.map((el) => {
      let top = 0;
      let size = 0;
      for (const child of el.querySelectorAll('*')) {
        if (![...child.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) continue;
        const fontSize = parseFloat(getComputedStyle(child).fontSize);
        if (fontSize > size) {
          size = fontSize;
          top = child.getBoundingClientRect().top;
        }
      }
      return { card: Math.round(el.getBoundingClientRect().top), value: Math.round(top) };
    })
  );
}

// KpiGrid never leaves a hole: whatever the width, each row of tiles runs from the left edge of the
// grid to its right edge.
for (const width of [1280, 1536, 1600]) {
  test.describe(`the KPI tiles at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });
    for (const { path, label, first } of KPI_PAGES) {
      test(`${path}: every row of tiles is full`, async ({ page }) => {
        const { grid, cards } = await kpiGrid(page, path, label, first);
        const g = await box(grid, 'the grid');
        const boxes = await cards.evaluateAll((els) =>
          els.map((el) => {
            const b = el.getBoundingClientRect();
            return { top: Math.round(b.top), left: b.left, right: b.right };
          })
        );
        for (const top of new Set(boxes.map((b) => b.top))) {
          const row = boxes.filter((b) => b.top === top);
          expect(Math.min(...row.map((b) => b.left)), `row at ${top}: left edge`).toBeCloseTo(
            g.x,
            0
          );
          expect(Math.max(...row.map((b) => b.right)), `row at ${top}: right edge`).toBeCloseTo(
            g.x + g.width,
            0
          );
        }
      });

      test(`${path}: the values of a row share one top`, async ({ page }) => {
        const { cards } = await kpiGrid(page, path, label, first);
        const tops = await valueTops(cards);
        for (const line of new Set(tops.map((t) => t.card))) {
          const values = tops.filter((t) => t.card === line).map((t) => t.value);
          expect(
            Math.max(...values) - Math.min(...values),
            `values of the line at ${line}: ${values.join(', ')}`
          ).toBeLessThanOrEqual(1);
        }
      });
    }
  });
}

// The help of a tile follows its label, on the label's line: nothing is left under the sparkline.
for (const { path, labels } of [
  { path: '/', labels: ['CPU allocated', 'GPU allocated', 'Power state'] },
  { path: '/slurm', labels: ['CPUs allocated', 'GPUs allocated'] },
]) {
  for (const width of [1280, 1600]) {
    test(`${path} at ${width} px: the help of a tile sits on its label's line`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.goto(path);
      for (const name of labels) {
        const label = page.getByText(name, { exact: true });
        await expect(label).toBeVisible();
        const help = label.locator('xpath=../following-sibling::span//button');
        const [l, h] = [await box(label, `${name} label`), await box(help, `${name} help`)];
        expect(h.x, `${name}: help starts after the label`).toBeGreaterThanOrEqual(l.x);
        expect(
          h.y + h.height / 2,
          `${name}: help center against label line`
        ).toBeGreaterThanOrEqual(l.y);
        expect(h.y + h.height / 2, `${name}: help center against label line`).toBeLessThanOrEqual(
          l.y + l.height
        );
      }
    });
  }
}

test.describe('the KPI tiles at 1 280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  for (const { path, label, first } of KPI_PAGES) {
    test(`${path}: no card overlaps another, and none clips its content`, async ({ page }) => {
      const { cards } = await kpiGrid(page, path, label, first);
      const boxes = await cards.evaluateAll((els) =>
        els.map((el) => {
          const b = el.getBoundingClientRect();
          // Text or a child that leaves the card on the right or at the bottom.
          let over = 0;
          for (const child of el.querySelectorAll('*')) {
            const c = child.getBoundingClientRect();
            if (c.width === 0 || c.height === 0) continue;
            over = Math.max(over, c.right - b.right, c.bottom - b.bottom);
          }
          return { x: b.x, y: b.y, width: b.width, height: b.height, over };
        })
      );
      for (const [i, a] of boxes.entries()) {
        expect(a.over, `card ${i}: px outside the card`).toBeLessThanOrEqual(1);
        for (const b of boxes.slice(i + 1)) {
          const apart =
            a.y + a.height <= b.y + 1 ||
            b.y + b.height <= a.y + 1 ||
            a.x + a.width <= b.x + 1 ||
            b.x + b.width <= a.x + 1;
          expect(apart, 'two KPI cards overlap').toBe(true);
        }
      }
    });
  }
});

test("the Customize button has the bell's size and border color", async ({ page }) => {
  await page.goto('/');
  const customize = page.getByRole('button', { name: 'Customize' });
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(customize).toBeVisible();
  const [c, b] = [await box(customize, 'Customize'), await box(bell, 'the bell')];
  expect([c.width, c.height]).toEqual([b.width, b.height]);
  const border = (l: Locator) => l.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await border(customize)).toBe(await border(bell));
});

test("the Customize button has the bell's border color in a dark theme", async ({ page }) => {
  await page.goto('/');
  const customize = page.getByRole('button', { name: 'Customize' });
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(customize).toBeVisible();
  // The default theme is the dark deep-blue one: the colors read are not the light ones read twice.
  await expect(page.locator('html')).toHaveClass(/deep-blue/);
  const border = (l: Locator) => l.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(await border(customize)).toBe(await border(bell));
});

// A pack names its jobs with a 36-character uuid, which took up to five lines of a Job column at
// 1 024 px. The column shows its first 8 characters on one line; the cell keeps the whole id, in
// the title and for a screen reader. The seed's jobs: three, two of them on c212.
for (const width of [1024, 1440]) {
  test(`at ${width} px a job id keeps one line in each Job column`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const [url, name] of [
      ['/', 'Recent actions'],
      ['/slurm', 'Last Slurm actions'],
      ['/hosts/c212/journal', 'Actions on this host'],
    ]) {
      await page.goto(url);
      const shown = page.getByRole('table', { name }).getByText(/^[0-9a-f]{8}…$/);
      await expect(shown.first()).toBeVisible();
      for (const id of await shown.all()) {
        expect(await lineCount(id)).toBe(1);
        const full = await id.locator('xpath=..').getAttribute('title');
        expect(full).toMatch(
          /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
        );
        expect(full!.startsWith((await id.innerText()).slice(0, 8))).toBe(true);
        await expect(
          page.getByRole('table', { name }).getByRole('cell', { name: full! })
        ).toBeVisible();
      }
    }
  });
}
