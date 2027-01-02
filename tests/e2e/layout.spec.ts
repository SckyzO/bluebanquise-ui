import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes, scrollWidths, switchRole } from './helpers';

// Layout checks, shared by the pages that fill or balance their columns. The reference width is
// 1 600 px; the two-column fills apply from `xl` (1 280 px) up, on the Overview from 1 880 px.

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
async function bottoms(page: Page, names: string[]): Promise<number[]> {
  const cards = names.map((name) => panel(page, name));
  for (const [i, name] of names.entries()) {
    await expect(cards[i], `the card "${name}"`).toHaveCount(1);
  }
  return (await boxes(page, ...cards)).map((b) => b.y + b.height);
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

for (const [width, height] of [
  [1880, 1000],
  [2560, 1440],
] as const) {
  test.describe(`overview at ${width} px`, () => {
    test.use({ viewport: { width, height } });

    test('the cards of a row start and end together, operator and viewer', async ({ page }) => {
      const list = panel(page, 'What needs someone');
      const map = panel(page, 'Cluster map');
      const charts = panel(page, 'Load and power');
      const happened = panel(page, 'What happened');
      const sideBySide = async (left: Locator, right: Locator) => {
        const [l, r] = await boxes(page, left, right);
        expect(r.x).toBeGreaterThan(l.x + l.width);
        expect(Math.abs(l.y - r.y)).toBeLessThanOrEqual(1);
        expect(Math.abs(l.y + l.height - r.y - r.height)).toBeLessThanOrEqual(1);
      };
      await page.goto('/');
      await expect(happened).toBeVisible();
      await sideBySide(list, map);
      await sideBySide(charts, happened);
      // The links end the card, whatever room its rows leave.
      const links = list
        .getByRole('listitem')
        .filter({ hasText: /alerts fire/ })
        .locator('..');
      const [card, last] = await boxes(page, list, links);
      expect(card.y + card.height - last.y - last.height).toBeLessThanOrEqual(2);

      // With no What happened, the charts have the width of the two.
      await switchRole(page, 'Viewer');
      await expect(happened).toHaveCount(0);
      await sideBySide(list, map);
      const [l, m, p] = await boxes(page, list, map, charts);
      expect(Math.abs(p.x - l.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(p.x + p.width - m.x - m.width)).toBeLessThanOrEqual(1);
    });
  });
}

test('the whole overview is on a screen of 2 560 by 1 440 px', async ({ page }) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.goto('/');
  await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
  await expect(page.getByRole('table', { name: 'What needs someone' })).toBeVisible();
  const past = () => page.locator('main').evaluate((el) => el.scrollHeight - el.clientHeight);
  await expect.poll(past).toBeLessThanOrEqual(0);
});

test.describe('overview at 1 440 px', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('what needs someone first is in view without a scroll, on rows of one line', async ({
    page,
  }) => {
    await page.goto('/');
    const rows = page.getByRole('table', { name: 'What needs someone' }).locator('tbody tr');
    await expect(rows).toHaveCount(7);
    for (const row of await rows.all()) await expect(row).toBeInViewport({ ratio: 1 });
    for (const { height } of await boxes(page, ...(await rows.all()))) {
      // An avatar gives its row a fraction of a pixel more.
      expect(Math.round(height)).toBeGreaterThanOrEqual(49);
      expect(Math.round(height)).toBeLessThanOrEqual(51);
    }
  });
});

test.describe('overview at 1 600 px', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  test('small map groups share one line', async ({ page }) => {
    await page.goto('/');
    const names = ['fn_management', 'fn_login', 'fn_storage', 'fn_service'];
    // A group is a list named by its id, under its line; its parent is the group's box.
    const groups = names.map((id) =>
      page.getByRole('list', { name: id, exact: true }).locator('xpath=..')
    );
    for (const group of groups) await expect(group).toBeVisible();
    const tops = (await boxes(page, ...groups)).map((b) => Math.round(b.y));
    expect(new Set(tops).size).toBe(1);
  });
});

// 1 879 is the edge where the columns are most likely to overlap.
test('just below 1 880 px the overview is one column, with nothing clipped', async ({ page }) => {
  await page.setViewportSize({ width: 1879, height: 1000 });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'What happened', exact: true })).toBeVisible();
  const names = ['What needs someone', 'Cluster map', 'Load and power', 'What happened'];
  const cards = names.map((n) => panel(page, n));
  for (const [i, n] of names.entries()) await expect(cards[i], n).toHaveCount(1);

  const places = await boxes(page, ...cards);
  for (const [i, below] of places.slice(1).entries()) {
    const above = places[i];
    expect(below.y, `"${names[i + 1]}" under "${names[i]}"`).toBeGreaterThan(
      above.y + above.height
    );
    expect(below.x).toBe(above.x);
    expect(below.width).toBe(above.width);
  }

  // A card clips, and a region scrolls, what falls under its bottom edge. `scrollHeight` is not
  // the test: the feed lists keep an empty 32 px under their last item (`pb-8` and a `-mb-8` that
  // does not cancel it), so look at the text itself: the lowest line of text must sit inside the
  // box. In one column What happened grows with the page, and has no region that scrolls.
  for (const [i, c] of cards.entries()) {
    expect(await textBelow(c), `${names[i]}: px of text under the card`).toBeLessThanOrEqual(1);
  }
  await expect(page.getByRole('region', { name: 'What happened, scrollable' })).toHaveCount(0);
});

// In one column it grows with the page; beside the charts it has their height, and is a tab stop.
test('What happened scrolls beside the charts only, by the keyboard too', async ({ page }) => {
  await page.setViewportSize({ width: 1879, height: 1000 });
  await page.goto('/');
  const happened = page.getByRole('region', { name: 'What happened, scrollable', exact: true });
  await expect(page.getByRole('list', { name: 'What happened' })).toBeVisible();
  await expect(happened).toHaveCount(0);

  await page.setViewportSize({ width: 1880, height: 1000 });
  await expect
    .poll(() => textBelow(happened), 'px of its text under the region')
    .toBeGreaterThan(1);
  await expect(happened).toHaveAttribute('tabindex', '0');
  await happened.focus();
  await page.keyboard.press('End');
  await expect.poll(() => happened.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  await expect.poll(() => textBelow(happened)).toBeLessThanOrEqual(1);
});

// Many hosts that make no range, and a reason with a word longer than the card.
test('a drain of many scattered hosts stays inside the What happened card', async ({ page }) => {
  // The dialog leaves out the nodes that the seed has drained or down.
  const drained = new Set([17, 145, 211]);
  const odd = Array.from({ length: 150 }, (_, i) => 2 * i + 1).filter((n) => !drained.has(n));
  const set = `c[${odd.map((n) => String(n).padStart(3, '0')).join(',')}]`;
  const reason = `swap ${'0123456789'.repeat(12)}`;
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/');
  const region = page.getByRole('list', { name: 'What happened' });
  await expect(region).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill(set);
  await page.getByRole('option', { name: 'Drain…' }).click();
  const dialog = page.getByRole('dialog', { name: /^Drain/ });
  await dialog.getByLabel(/^Reason/).fill(reason);
  await dialog.getByRole('textbox', { name: /^Type \d+ to confirm$/ }).fill(String(odd.length));
  await dialog.getByRole('button', { name: `Drain ${odd.length} nodes` }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toHaveCount(0);

  const row = region.getByRole('listitem').filter({ hasText: reason });
  const names = row.getByTitle(set, { exact: true });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await names.scrollIntoViewIfNeeded();
    for (const part of [
      row.getByText(/\(\d+\)$/),
      row.getByText(/Slurm by jdoe$/),
      row.locator('time'),
    ]) {
      await expect(part).toBeInViewport({ ratio: 1 });
    }
    await expect(row).toContainText(`(${odd.length})`);
    // Cut on its line, and the reason too, which leaves the result in view.
    const [card, cut, said] = await boxes(page, region, names, row.getByTitle(reason));
    expect(cut.height, `height of the names at ${width} px`).toBeLessThanOrEqual(24);
    expect(said.height, `height of the reason at ${width} px`).toBeLessThanOrEqual(24);
    await expect(row.getByText(/^(Success|\d+ of \d+ done|Running on)/)).toBeInViewport({
      ratio: 1,
    });
    expect(cut.x + cut.width).toBeLessThanOrEqual(card.x + card.width);
    expect(await region.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0);
    expect(await scrollWidths(page, width)).toEqual([]);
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

// Where the Probes section has room, a probe name keeps one line, whatever the appearance. The
// longest label of the seed, "Matches the inventory" (the drift check), is at its widest in
// Montserrat at the xl text size, the widest of the five web fonts at the largest size, and it
// has 20 px less room behind the chevron of a failed check: c212 is switched off in the seed, so
// Probe now fails its drift check. Cosmos's default name column, 10 rem, would wrap it, and so
// would 13 rem.
test.describe('host Probes at 1 920 px', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('a failed check keeps the longest label on one line in the widest web font and text size', async ({
    page,
  }) => {
    await page.addInitScript(() => {
      localStorage.setItem(
        'bbui.appearance',
        JSON.stringify({ font: 'montserrat', textSize: 'xl' })
      );
    });
    await page.goto('/hosts/c212/probes');
    // At the default appearance the label fits 13 rem: the test proves nothing unless both apply.
    await expect(page.locator('html')).toHaveAttribute('data-font', 'montserrat');
    await expect(page.locator('html')).toHaveAttribute('data-text-size', 'xl');
    const probes = panel(page, 'Probes');
    await expect(probes.getByText('Matches the inventory', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Probe now', exact: true }).click();
    // A check's name is a button, with the chevron, only when it failed with an output.
    await expect(probes.getByRole('button', { name: 'Matches the inventory' })).toBeVisible({
      timeout: 20_000,
    });
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    expect(await lineCount(probes.getByText('Matches the inventory', { exact: true }))).toBe(1);
  });
});

// At 1 080 px the Probes section is a column of about 46 rem: Cosmos 0.13 lays each check on two
// lines there (77 px with its padding), where 0.12 stacked its five parts (145 px).
test.describe('host Probes at 1 080 px', () => {
  test.use({ viewport: { width: 1080, height: 1000 } });

  test('a check of the Probes panel takes two lines, not five', async ({ page }) => {
    await page.goto('/hosts/g001/probes');
    const name = panel(page, 'Probes').getByText('Matches the inventory', { exact: true });
    await expect(name).toBeVisible();
    const row = name.locator('xpath=ancestor::li[1]');
    const { height } = await box(row, 'the check row');
    const line = await name.evaluate((el) => parseFloat(getComputedStyle(el).lineHeight));
    expect(height).toBeLessThan(line * 4.5);
  });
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
    const bar = page
      .getByRole('table', { name: 'Partitions by node state' })
      .getByRole('img')
      .first();
    await expect(bar).toBeVisible();
    const barWidth = (await box(bar, 'the first state bar')).width;
    expect(barWidth, 'the bar fills its column').toBeGreaterThanOrEqual(200);
    expect(barWidth).toBeLessThanOrEqual(panelBox.width / 3);

    await page.getByRole('radio', { name: 'Cards' }).click();
    const cards = page.getByRole('region', { name: /^Partition / });
    await expect(cards).toHaveCount(6);
    // The region is the grid cell; the card is its only child, the box that is drawn.
    const drawn = Array.from({ length: 6 }, (_, i) => cards.nth(i).locator('xpath=./*[1]'));
    const places = await boxes(page, ...drawn);
    const row = places.filter((b) => Math.abs(b.y - places[0].y) <= 1).map((b) => b.y + b.height);
    expect(row.length).toBeGreaterThan(1);
    expect(Math.max(...row) - Math.min(...row)).toBeLessThanOrEqual(1);
  });
});

for (const { width, height, across } of [
  { width: 1440, height: 900, across: true },
  // Side by side at their narrowest.
  { width: 640, height: 900, across: true },
  { width: 390, height: 844, across: false },
]) {
  test(`the charts of the overview fit at ${width} px, and no two labels of an axis touch`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/');
    const card = page.getByRole('region', { name: 'Load and power', exact: true });
    const charts = [
      'Allocated by Slurm, last 30 minutes, in percent',
      'Power, last 30 minutes, in kilowatts',
    ].map((name) => card.getByRole('application', { name, exact: true }));
    for (const chart of charts) await expect(chart).toBeVisible();
    const [slurm, power] = await boxes(page, ...charts);
    // Side by side, or one under the other.
    if (across) expect(power.x).toBeGreaterThan(slurm.x + slurm.width);
    else expect(power.y).toBeGreaterThan(slurm.y + slurm.height);
    for (const chart of charts) {
      const labels = chart.locator(
        '.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value'
      );
      await expect(labels.first()).toBeVisible();
      for (const text of await labels.allTextContents()) expect(text).toMatch(/^\d\d:\d[05]$/);
      const places = await boxes(page, ...(await labels.all()));
      expect(places.length).toBeGreaterThanOrEqual(3);
      for (const [i, next] of places.slice(1).entries())
        expect(next.x).toBeGreaterThan(places[i].x + places[i].width);
    }
  });
}

test('6 hours on Overview carries to a host page and shows the generated-history note', async ({
  page,
}) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Time range: Last 30 minutes' }).click();
  await page.getByRole('menuitemradio', { name: 'Last 6 hours' }).click();
  const card = page.getByRole('region', { name: 'Load and power', exact: true });
  await expect(card.getByLabel('Power, last 6 hours, in kilowatts')).toBeVisible();
  const notes = card.getByRole('button', {
    name: /Before \d\d:\d\d: generated history \(demo\)$/,
  });
  // The CPUs, the GPUs and the power.
  await expect(notes).toHaveCount(3);
  // The map leads to the host page in the same session: the pick comes along, and the page writes it into its URL.
  await page.getByRole('button', { name: /^c017,/ }).click();
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Time range')).toHaveValue('6h');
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

for (const width of [390, 360]) {
  test(`at ${width} px, the search is a button like its neighbours in the top bar`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto('/');
    const bar = page.getByRole('banner');
    const sizeOf = async (name: RegExp) =>
      (await bar.getByRole('button', { name }).boundingBox())!.width;
    await expect(bar.getByText('Simulated cluster')).toBeAttached();
    expect(await sizeOf(/^Search pages and hosts/)).toBeGreaterThanOrEqual(36);
    expect(await sizeOf(/^Customize$/)).toBeGreaterThanOrEqual(36);
    // The badge is a button too, large enough for a finger, and the bar is no higher for it.
    const badge = (await bar.getByRole('button', { name: /Simulated cluster$/ }).boundingBox())!;
    expect(badge.width).toBeGreaterThanOrEqual(44);
    expect(badge.height).toBeGreaterThanOrEqual(44);
    expect((await bar.boundingBox())!.height).toBe(72);
    expect(await bar.evaluate((el) => el.scrollWidth <= window.innerWidth)).toBe(true);
  });
}

// The KPI tiles: those of the Overview and of the Slurm page. The grid
// of the Slurm page is the parent of the cell of the first tile; the tiles are the children of the
// cells.
const KPI_PAGES = [
  { path: '/', label: 'Firing alerts', first: 'Issues, nobody on it', count: 6 },
  { path: '/slurm', label: 'GPUs allocated', first: 'In production', count: 5 },
] as const;

async function kpiGrid(page: Page, { path, label, first, count }: (typeof KPI_PAGES)[number]) {
  await page.goto(path);
  await expect(page.getByText(label, { exact: true })).toBeVisible();
  const cell = page
    .getByText(first, { exact: true })
    .first()
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " grid ")][1]');
  const grid = path === '/' ? page.locator('[data-tiles]') : cell.locator('xpath=..');
  const cards = grid.locator(':scope > *');
  await expect(cards).toHaveCount(count);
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
    for (const kpis of KPI_PAGES) {
      test(`${kpis.path}: every row of tiles is full`, async ({ page }) => {
        const { grid, cards } = await kpiGrid(page, kpis);
        const [g, ...places] = await boxes(page, grid, ...(await cards.all()));
        const tiles = places.map((b) => ({
          top: Math.round(b.y),
          left: b.x,
          right: b.x + b.width,
        }));
        for (const top of new Set(tiles.map((b) => b.top))) {
          const row = tiles.filter((b) => b.top === top);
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

      test(`${kpis.path}: the values of a row share one top`, async ({ page }) => {
        const { cards } = await kpiGrid(page, kpis);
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

// The help of a tile follows its label, on the label's line: nothing is left under the value.
for (const width of [1280, 1600]) {
  test(`/slurm at ${width} px: the help of a tile sits on its label's line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/slurm');
    for (const name of ['CPUs allocated', 'GPUs allocated']) {
      const label = page.getByText(name, { exact: true });
      await expect(label).toBeVisible();
      const help = label.locator('xpath=../following-sibling::span//button');
      const [l, h] = await boxes(page, label, help);
      expect(h.x, `${name}: help starts after the label`).toBeGreaterThanOrEqual(l.x);
      expect(h.y + h.height / 2, `${name}: help center against label line`).toBeGreaterThanOrEqual(
        l.y
      );
      expect(h.y + h.height / 2, `${name}: help center against label line`).toBeLessThanOrEqual(
        l.y + l.height
      );
    }
  });
}

test.describe('the KPI tiles at 1 280 px', () => {
  test.use({ viewport: { width: 1280, height: 900 } });
  for (const kpis of KPI_PAGES) {
    test(`${kpis.path}: no card overlaps another, and none clips its content`, async ({ page }) => {
      const { cards } = await kpiGrid(page, kpis);
      const places = await cards.evaluateAll((els) =>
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
      for (const [i, a] of places.entries()) {
        expect(a.over, `card ${i}: px outside the card`).toBeLessThanOrEqual(1);
        for (const b of places.slice(i + 1)) {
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

test.describe('the top bar', () => {
  const PAGES = ['/logs', '/operations', '/hosts/c330', '/hosts/login1/inventory'];
  const bar = async (page: Page) => {
    const header = page.getByRole('banner');
    const [all, title, search, customize, person, badge] = await boxes(
      page,
      header,
      header.locator('p'),
      header.getByRole('button', { name: /Search pages and hosts/ }),
      header.getByRole('button', { name: 'Customize' }),
      header.getByRole('button', { name: /^User menu/ }),
      header.getByRole('button', { name: /Simulated cluster/ })
    );
    return { all, title, search, customize, person, badge };
  };

  for (const width of [640, 768, 1024, 1366, 1920, 2560]) {
    test(`at ${width} px keeps the search in one place, as high as the buttons`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      const places: [number, number][] = [];
      for (const url of PAGES) {
        await page.goto(url);
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        const { all, title, search, customize, person, badge } = await bar(page);
        expect([search.height, person.height], url).toEqual([customize.height, customize.height]);
        expect(customize.height).toBe(40);
        expect(search.x - (title.x + title.width), url).toBeGreaterThanOrEqual(8);
        expect(badge.x - (search.x + search.width), url).toBeGreaterThanOrEqual(8);
        // The badge is on one line, its short word where the search needs the room.
        expect(badge.width, url)[width >= 1366 ? 'toBeGreaterThan' : 'toBeLessThan'](60);
        expect(person.x + person.width, url).toBeLessThanOrEqual(all.x + all.width);
        // The whole of the text of the search shows, its shortcut only where there is room for it.
        const placeholder = page.getByRole('banner').getByText('Search pages and hosts');
        const lost = await placeholder.evaluate((el) => {
          const box = el.closest('span')!;
          return box.scrollWidth - box.clientWidth;
        });
        expect(lost, url).toBe(0);
        const shortcut = page.getByRole('banner').locator('kbd').first();
        await expect(shortcut).toBeVisible({ visible: ![640, 1024].includes(width) });
        // The whole of the title shows. Under 1024 px the longest ones are cut.
        const cut = await page
          .getByRole('banner')
          .locator('p')
          .evaluate((el) => el.scrollWidth - el.clientWidth);
        if (width >= 1024 || url === '/operations') expect(cut, url).toBe(0);
        if (width >= 1366) {
          const middle = (b: { x: number; width: number }) => b.x + b.width / 2;
          expect(Math.abs(middle(search) - middle(all)), url).toBeLessThanOrEqual(1);
          expect(search.width).toBe(448);
        }
        places.push([search.x, search.width]);
      }
      expect(places).toEqual(PAGES.map(() => places[0]));
    });
  }

  for (const density of ['compact', 'comfortable']) {
    test(`is as even in the ${density} density`, async ({ page }) => {
      await page.setViewportSize({ width: 1920, height: 900 });
      await page.addInitScript(
        (density) => localStorage.setItem('bbui.appearance', JSON.stringify({ density })),
        density
      );
      await page.goto('/logs');
      await expect(page.locator('html')).toHaveAttribute('data-density', density);
      const { all, search, customize, person } = await bar(page);
      expect([search.height, person.height]).toEqual([customize.height, customize.height]);
      const middle = (b: { x: number; width: number }) => b.x + b.width / 2;
      expect(Math.abs(middle(search) - middle(all))).toBeLessThanOrEqual(1);
    });
  }

  for (const width of [390, 360, 320]) {
    test(`at ${width} px the search is a square as high as the buttons`, async ({ page }) => {
      await page.setViewportSize({ width, height: 844 });
      await page.goto('/');
      const header = page.getByRole('banner');
      const [search, customize, person] = await boxes(
        page,
        header.getByRole('button', { name: /Search pages and hosts/ }),
        header.getByRole('button', { name: 'Customize' }),
        header.getByRole('button', { name: /^User menu/ })
      );
      expect([search.width, search.height]).toEqual([customize.width, customize.height]);
      expect(person.height).toBe(customize.height);
      // Nothing touches, and nothing goes out of the bar.
      const all = await header
        .getByRole('button')
        .evaluateAll((els) =>
          els.map((el) => el.getBoundingClientRect()).map((r) => [r.left, r.right])
        );
      for (const [i, [left]] of all.entries()) {
        expect(left - (all[i - 1]?.[1] ?? 0)).toBeGreaterThanOrEqual(8);
      }
      expect(all.at(-1)![1]).toBeLessThanOrEqual(width - 8);
    });
  }
});

test("the Customize button has the bell's size and border color", async ({ page }) => {
  await page.goto('/');
  const customize = page.getByRole('button', { name: 'Customize' });
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(customize).toBeVisible();
  const [c, b] = await boxes(page, customize, bell);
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
      ['/slurm', 'Slurm drains and resumes'],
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
