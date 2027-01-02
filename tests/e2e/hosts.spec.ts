import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes } from './helpers';

// The table of Hosts, as only a browser lays it out: the frame it scrolls in from 1024 px up, the
// heights of its rows and of a phone's cards, and the titles of what is cut.

const list = (page: Page) => page.getByRole('group', { name: 'Host list' });
/** The table with its toolbar and its footer. */
const frame = (page: Page) => list(page).locator('> div');
/** The box of the rows, under the toolbar: what scrolls in the frame. */
const rowsBox = (page: Page) => list(page).locator('div:has(> table)');
const row = (page: Page, host: string) =>
  list(page)
    .locator('tbody tr')
    .filter({ has: page.getByRole('link', { name: host, exact: true }) });

/** Ticks the boxes of `hosts`, or unticks them: by their label, as the drawn box lies over the input. */
async function tick(page: Page, ...hosts: string[]) {
  for (const host of hosts) {
    await list(page)
      .getByRole('checkbox', { name: `Select row ${host}`, exact: true })
      .locator('xpath=..')
      .click();
  }
}
/** The bar that takes the place of the toolbar once a host is selected. */
const bar = (page: Page) => list(page).locator('[data-selection-bar]');

async function filterNodes(page: Page, set: string) {
  const field = page.getByRole('textbox', { name: 'Nodes' });
  await field.fill(set);
  await field.press('Enter');
}

async function open(page: Page, url = '/hosts') {
  await page.goto(url);
  await expect(list(page).locator('tbody tr').first().getByRole('link').first()).toBeVisible();
  // The lines of the fallback font have another height.
  await page.evaluate(async () => void (await document.fonts.ready));
}

/** How far `box` has scrolled, and how far it can. */
const scrollOf = (box: Locator) =>
  box.evaluate((el) => ({ at: el.scrollTop, most: el.scrollHeight - el.clientHeight }));

const scrollTo = (box: Locator, top: number) =>
  box.evaluate((el, top) => {
    el.scrollTop = top;
  }, top);

/** Between the end of the frame and the end of `main`, whose own padding it is, in px. */
async function gapUnder(page: Page) {
  const [main, table] = await boxes(page, page.getByRole('main'), frame(page));
  return main.y + main.height - (table.y + table.height);
}

async function expectPageStill(page: Page) {
  expect(await scrollOf(page.getByRole('main'))).toEqual({ at: 0, most: 0 });
}

async function expectGap(page: Page) {
  const gap = await gapUnder(page);
  expect(gap).toBeGreaterThanOrEqual(31);
  expect(gap).toBeLessThanOrEqual(33);
}

for (const viewport of [
  { width: 2560, height: 1440 },
  { width: 1440, height: 900 },
]) {
  test.describe(`at ${viewport.width}x${viewport.height}`, () => {
    test.use({ viewport });

    test('the column names stay in view, in a frame that ends with the page', async ({ page }) => {
      await open(page);
      await expectPageStill(page);
      await expectGap(page);

      await scrollTo(rowsBox(page), 900);
      expect((await scrollOf(rowsBox(page))).at).toBe(900);
      const name = page.getByRole('columnheader', { name: 'Host', exact: true });
      await expect(name).toBeInViewport({ ratio: 1 });
      const [head, box] = await boxes(page, name, rowsBox(page));
      expect(Math.abs(head.y - box.y)).toBeLessThanOrEqual(1);
      await expectPageStill(page);
      await expectGap(page);
    });

    test('the bar of the selected hosts stays in view, on one line', async ({ page }) => {
      await open(page);
      await tick(page, 'c017', 'c098', 'c145', 'c330');
      await scrollTo(rowsBox(page), 900);
      expect((await scrollOf(rowsBox(page))).at).toBe(900);
      const set = bar(page).getByTitle('c[017,098,145,330]');
      const probe = bar(page).getByRole('button', { name: 'Probe now' });
      for (const part of [bar(page), set, probe]) await expect(part).toBeInViewport({ ratio: 1 });
      const [whole, text, button] = await boxes(page, bar(page), set, probe);
      expect(whole.height).toBeLessThan(60);
      expect(button.x - (text.x + text.width)).toBeCloseTo(24, 0);
      await expectPageStill(page);
    });
  });
}

test.describe('at 1280x720, too low for the least frame', () => {
  test.use({ viewport: { width: 1280, height: 720 } });

  test('the page scrolls too, and its end shows the end of the frame', async ({ page }) => {
    await open(page);
    const main = page.getByRole('main');
    expect((await scrollOf(main)).most).toBeGreaterThan(0);
    expect((await scrollOf(rowsBox(page))).most).toBeGreaterThan(0);
    await scrollTo(main, 10_000);
    await expectGap(page);
  });

  test('the bar of every host keeps one line, and the set gives way to the hidden count', async ({
    page,
  }) => {
    await open(page);
    await list(page).getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
    await filterNodes(page, 'c[001-004]');
    const away = bar(page).getByText('484 not in this list');
    await expect(bar(page).getByText('488 selected')).toBeVisible();
    await expect(away).toBeVisible();
    const probe = bar(page).getByRole('button', { name: 'Probe now' });
    const [whole, set, count, button] = await boxes(
      page,
      bar(page),
      bar(page).locator('span[title]'),
      away,
      probe
    );
    expect(whole.height).toBeLessThan(60);
    expect(set.width).toBeGreaterThanOrEqual(64);
    expect(count.x - (set.x + set.width)).toBeCloseTo(12, 0);
    expect(button.x - (count.x + count.width)).toBeCloseTo(8, 0);
    // The cut set gives way to the buttons only: they end near the end of the bar.
    expect(
      await bar(page)
        .locator('span[title]')
        .evaluate((el) => el.scrollWidth > el.clientWidth)
    ).toBe(true);
    const last = (await bar(page)
      .getByRole('button', { name: /^Actions/ })
      .boundingBox())!;
    const left = whole.x + whole.width - (last.x + last.width);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThan(48);
  });

  test('a reason that is cut has its title under the pointer, and opens the host', async ({
    page,
  }) => {
    await open(page, '/hosts?nodes=c098');
    const reason = row(page, 'c098').getByTitle(/^Slurm: drained, IB link flapping/);
    expect(await reason.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
    await reason.hover();
    const { hovered, whole } = await reason.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      const top = document.elementFromPoint(x + width / 2, y + height / 2);
      return { hovered: top?.closest('[title]')?.getAttribute('title'), whole: el.textContent };
    });
    expect(hovered).toBe(whole);
    await reason.click();
    await expect(page).toHaveURL(/\/hosts\/c098$/);
  });
});

test.describe('at 1920x1080', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  // The paper is narrower than the widths that take Supervision and Group away.
  test('a print keeps the filter and the sort of the columns a narrow window has not', async ({
    page,
  }) => {
    await open(page);
    await list(page).getByRole('button', { name: 'Filter Supervision' }).click();
    await page.getByRole('checkbox', { name: 'Error', exact: true }).check();
    await page.keyboard.press('Escape');
    await list(page).getByRole('button', { name: 'Group', exact: true }).click();
    const rows = list(page).locator('tbody tr');
    const sorted = list(page).getByRole('columnheader', { name: 'Group' });
    await expect(sorted).toHaveAttribute('aria-sort', 'ascending');
    const before = await rows.allInnerTexts();
    expect(before.length).toBeGreaterThan(0);
    expect(before.length).toBeLessThan(50);

    /** For the start and the end of the print: whether it is on, and whether the page is as wide. */
    type Seen = { printing: boolean; wide: boolean }[];
    const seen = await page.evaluateHandle(() => {
      const seen: Seen = [];
      const print = matchMedia('print');
      print.addEventListener('change', () => {
        seen.push({ printing: print.matches, wide: matchMedia('(min-width: 1400px)').matches });
      });
      return seen;
    });
    await page.pdf({ format: 'A4' });
    await expect
      .poll(() => seen.jsonValue())
      .toEqual([
        { printing: true, wide: false },
        { printing: false, wide: true },
      ]);
    await expect(rows).toHaveCount(before.length);
    expect(await rows.allInnerTexts()).toEqual(before);
    await expect(sorted).toHaveAttribute('aria-sort', 'ascending');
    await expect(list(page).getByRole('button', { name: 'Clear all' })).toBeVisible();
  });
});

test.describe('at 1440x900', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  const next = (page: Page) => list(page).getByRole('button', { name: /^next/i });

  /** Does `act` from the end of the rows, and checks that it leaves them at their first one. */
  async function expectBackToTop(page: Page, act: () => Promise<void>) {
    const box = rowsBox(page);
    await scrollTo(box, 100_000);
    expect((await scrollOf(box)).at).toBeGreaterThan(900);
    await act();
    await expect.poll(async () => (await scrollOf(box)).at).toBe(0);
    // Not because the rows would now all fit.
    expect((await scrollOf(box)).most).toBeGreaterThan(900);
    await expect(list(page).locator('tbody tr').first()).toBeInViewport({ ratio: 1 });
  }

  test('a page, a sort, a filter and a search each start from the first row', async ({ page }) => {
    await open(page);
    await expectBackToTop(page, async () => {
      await next(page).click();
      await expect(list(page).getByRole('button', { name: /^(Page )?2$/ })).toHaveAttribute(
        'aria-current',
        'page'
      );
      await expect(next(page)).toBeFocused();
    });
    await expectBackToTop(page, async () => {
      const sort = list(page).getByRole('button', { name: 'Host', exact: true });
      await sort.click();
      await expect(sort).toBeFocused();
    });
    await expectBackToTop(page, async () => {
      await list(page).getByRole('button', { name: 'Filter Slurm' }).click();
      const allocated = page.getByRole('checkbox', { name: 'Allocated', exact: true });
      await allocated.check();
      await expect(allocated).toBeFocused();
      await page.keyboard.press('Escape');
    });
    await expectBackToTop(page, async () => {
      await page.getByRole('textbox', { name: /^Search the/ }).fill('c');
      await expect(page.getByRole('textbox', { name: /^Search the/ })).toBeFocused();
    });
    await expectBackToTop(page, () => page.getByRole('button', { name: /^OK \(/ }).click());
  });

  // The click leaves the field, which applies the set: the box then takes the hosts of that set.
  test('a set typed just before the box of the header is what the box selects', async ({
    page,
  }) => {
    await open(page);
    await page.getByRole('textbox', { name: 'Nodes' }).fill('c[001-004]');
    await list(page).getByRole('checkbox', { name: 'Select all rows' }).locator('xpath=..').click();
    await expect(bar(page).getByText('4 selected')).toBeVisible();
    await expect(bar(page).getByTitle('c[001-004]')).toBeVisible();
    await expect(list(page).locator('tbody tr')).toHaveCount(4);
  });

  // The simulator refuses no drain. c330's BMC does not answer, so it refuses the next boot device.
  test('hosts of two pages are drained, set to boot, retried, then put in maintenance', async ({
    page,
  }) => {
    await open(page);
    await tick(page, 'c330');
    await next(page).click();
    await tick(page, 'c050', 'c051');
    await filterNodes(page, 'c[050-051]');
    await expect(list(page).locator('tbody tr')).toHaveCount(2);
    const expectAllSelected = async () => {
      await expect(bar(page).getByText('3 selected')).toBeVisible();
      await expect(bar(page).getByTitle('c[050-051,330]')).toBeVisible();
      await expect(bar(page).getByText('1 not in this list')).toBeVisible();
    };
    await expectAllSelected();

    const outcomes = (dialog: Locator) =>
      dialog.getByRole('list', { name: 'Nodes' }).getByRole('listitem');
    /** Picks `item` in `menu`, and sends its dialog, `title`, with `reason`. */
    async function send(menu: RegExp, item: RegExp, title: string, reason: string) {
      await bar(page).getByRole('button', { name: menu }).click();
      await page.getByRole('menuitem', { name: item }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill(reason);
      await dialog.getByRole('button', { name: title }).click();
      return dialog;
    }
    async function close(dialog: Locator) {
      await dialog.getByRole('button', { name: 'Close', exact: true }).click();
      await expect(dialog).toHaveCount(0);
      await expectAllSelected();
    }

    const drain = await send(/^Actions/, /^Drain…/, 'Drain 3 nodes', 'pump swap, drain');
    await expect(drain.getByRole('heading', { name: 'Drain 3 nodes: 3 of 3 done' })).toBeVisible();
    await close(drain);

    const boot = await send(
      /^Power/,
      /^Network \(PXE\)/,
      'Next boot: network (PXE) on 3 nodes',
      'pump swap, reinstall'
    );
    await expect(boot.getByRole('heading', { name: /: 2 of 3 done$/ })).toBeVisible();
    const refused = outcomes(boot).filter({ hasText: 'Failed' });
    await expect(refused).toHaveCount(1);
    await expect(refused).toContainText('c330');
    // The retry is an action of its own, on the one node, and the dialog takes its name.
    await refused.getByRole('button', { name: 'Retry c330' }).click();
    const again = page.getByRole('dialog', { name: 'Next boot: network (PXE) on c330' });
    await expect(again.getByRole('heading', { name: / on c330: 0 of 1 done$/ })).toBeVisible();
    await expect(outcomes(again)).toHaveCount(1);
    await expect(again.getByRole('button', { name: 'Retry c330' })).toBeVisible();
    await close(again);

    const maintenance = await send(
      /^Actions/,
      /^Start maintenance…/,
      'Start maintenance on 3 nodes',
      'pump swap, maintenance'
    );
    await expect(maintenance.getByRole('heading', { name: /: 3 of 3 done$/ })).toBeVisible();
    await close(maintenance);

    // Not a load, which would start another cluster.
    await page.getByRole('navigation').getByRole('link', { name: 'Operations' }).click();
    await page.getByRole('tab', { name: 'Journal' }).click();
    const entries = page
      .getByRole('table', { name: 'Journal' })
      .getByRole('row')
      .filter({ hasText: 'pump swap' });
    // One entry an action, newest first.
    await expect(entries).toHaveCount(4);
    for (const [i, [set, reason]] of [
      ['c[050-051,330]', 'pump swap, maintenance'],
      ['c330', 'pump swap, reinstall'],
      ['c[050-051,330]', 'pump swap, reinstall'],
      ['c[050-051,330]', 'pump swap, drain'],
    ].entries()) {
      await expect(entries.nth(i).getByText(set!, { exact: true })).toBeVisible();
      await expect(entries.nth(i)).toContainText(reason!);
    }
  });

  test('the row with the focus is never under the column names', async ({ page }) => {
    await open(page);
    const names = list(page).locator('thead');
    /** Presses `key`, and gives the host of the row it reached and how far under the names it is. */
    const press = async (key: string) => {
      await page.keyboard.press(key);
      return names.evaluate((head) => {
        const reached = document.activeElement!.closest('tr')!;
        const under = head.getBoundingClientRect().bottom - reached.getBoundingClientRect().top;
        return { host: reached.querySelector('a')!.textContent, under };
      });
    };
    await list(page).locator('tbody tr').first().getByRole('link').first().focus();
    const down: string[] = [];
    for (let i = 0; i < 50; i++) {
      const { host, under } = await press('Tab');
      expect(under, host).toBeLessThanOrEqual(1);
      down.push(host);
    }
    // Two stops a row: its box and its link.
    expect(new Set(down).size).toBe(25);
    for (const above of down.slice(0, -1).reverse()) {
      const { host, under } = await press('Shift+Tab');
      expect(host).toBe(above);
      expect(under, host).toBeLessThanOrEqual(1);
    }
  });

  test('a button of the column names that takes the focus leaves the rows where they are', async ({
    page,
  }) => {
    await open(page);
    await scrollTo(rowsBox(page), 900);
    await list(page).getByRole('button', { name: 'Host', exact: true }).focus();
    await list(page).getByRole('button', { name: 'Filter Slurm' }).focus();
    expect((await scrollOf(rowsBox(page))).at).toBe(900);
  });

  test('Tab reaches the box of the rows, named Hosts, and Page Down scrolls it', async ({
    page,
  }) => {
    await open(page);
    const box = page.getByRole('region', { name: 'Hosts', exact: true });
    await page.getByRole('textbox', { name: /^Search the/ }).focus();
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    await page.keyboard.press('PageDown');
    await expect.poll(async () => (await scrollOf(box)).at).toBeGreaterThan(200);
    await expectPageStill(page);
  });

  test('the longest reason of a refused set shows whole under the field', async ({ page }) => {
    const odd = Array.from({ length: 20 }, (_, i) => String(i * 2 + 1).padStart(3, '0'));
    const field = page.getByRole('textbox', { name: 'Nodes' });
    await open(page, `/hosts?nodes=c[${odd.slice(0, 14).join(',')}]`);
    for (const refused of [
      `c[${'W'.repeat(80)}]`,
      `c[${odd.slice(0, 13).map((n) => `9${n.slice(1)}`)}]`,
    ]) {
      await field.fill(refused);
      await field.press('Enter');
      const reason = page.locator("[id$='-msg']");
      await expect(reason).toContainText(/The list still shows c\[001,.*\]\.$/);
      expect(await reason.evaluate((el) => el.scrollHeight - el.clientHeight)).toBe(0);
    }
  });

  test('a few hosts have a frame no higher than their rows', async ({ page }) => {
    await open(page, '/hosts?nodes=c[001-003]');
    await expect(list(page).locator('tbody tr')).toHaveCount(3);
    expect((await scrollOf(rowsBox(page))).most).toBe(0);
    const [table, last] = await boxes(page, frame(page), list(page).locator('tbody tr').last());
    // The border of the frame, and no footer for one page.
    expect(table.y + table.height - (last.y + last.height)).toBeLessThanOrEqual(2);
    await expectPageStill(page);
  });

  // The simulated sources always answer, so the banner is the configuration's, drawn in the same
  // place as the one of a source that has gone quiet, which lab/tests/browser/outage.spec.ts shows.
  test('a banner over the page shortens the frame', async ({ page }) => {
    await open(page);
    const [{ height }] = await boxes(page, frame(page));
    await page.route('**/config.json', (route) =>
      route.fulfill({ contentType: 'application/json', body: 'not JSON' })
    );
    await open(page);
    await expect(
      page.getByText('config.json is not valid JSON: using the defaults.')
    ).toBeVisible();
    await expectPageStill(page);
    await expectGap(page);
    const [shorter] = await boxes(page, frame(page));
    expect(shorter.height).toBeLessThan(height - 40);
  });

  test('only the Hosts tab has the frame', async ({ page }) => {
    const filled = page.locator('[data-fills-page]');
    await open(page);
    await expect(filled).toHaveCount(1);
    await expectPageStill(page);
    await page.getByRole('tab', { name: /^Groups/ }).click();
    await expect(page.getByRole('table', { name: 'Groups' }).getByText('rack_g03')).toBeVisible();
    await expect(filled).toHaveCount(0);
    // The page scrolls to the last group.
    expect((await scrollOf(page.getByRole('main'))).most).toBeGreaterThan(0);
  });

  for (const [density, least, most] of [
    ['default', 49, 51],
    ['compact', 41, 43],
  ] as const) {
    test(`a row is ${least} to ${most} px high with the ${density} density`, async ({ page }) => {
      await page.addInitScript((density) => {
        localStorage.setItem('bbui.appearance', JSON.stringify({ density }));
      }, density);
      await open(page);
      const heights = await list(page)
        .locator('tbody tr')
        .evaluateAll((rows) => rows.map((tr) => tr.getBoundingClientRect().height));
      expect(heights).toHaveLength(50);
      expect(Math.min(...heights)).toBeGreaterThanOrEqual(least);
      expect(Math.max(...heights)).toBeLessThanOrEqual(most);
    });
  }
});

test.describe('at 1023 px, where the page scrolls as a whole', () => {
  test.use({ viewport: { width: 1023, height: 900 } });

  test('the table has no frame of its own', async ({ page }) => {
    await open(page);
    expect((await scrollOf(rowsBox(page))).most).toBe(0);
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  const cards = (page: Page) => list(page).locator('li[data-row-key]');
  const heightsOf = (page: Page) =>
    cards(page).evaluateAll((all) => all.map((li) => li.getBoundingClientRect().height));

  async function openCards(page: Page, url = '/hosts') {
    await page.goto(url);
    await expect(cards(page).first()).toBeVisible();
    await page.evaluate(async () => void (await document.fonts.ready));
  }

  test('a print has the names of the hosts, and keeps the filter', async ({ page }) => {
    await openCards(page);
    await list(page)
      .getByRole('button', { name: /^Filters/ })
      .click();
    const sheet = page.getByRole('dialog');
    const states = sheet.getByRole('group', { name: 'Supervision' });
    // Its label: the box that Cosmos draws lies over the input.
    await states.getByText('Error', { exact: true }).click();
    await expect(states.getByRole('checkbox', { name: 'Error', exact: true })).toBeChecked();
    await sheet.getByRole('button', { name: /^Show \d+ row/ }).click();
    await expect(sheet).toHaveCount(0);
    const hosts = () =>
      cards(page).evaluateAll((all) => all.map((li) => li.getAttribute('data-row-key')!));
    const before = await hosts();
    expect(before.length).toBeGreaterThan(0);
    expect(before.length).toBeLessThan(50);

    // The page as a print lays it out on A4, held for the time to read it.
    await page.emulateMedia({ media: 'print' });
    await page.setViewportSize({ width: 794, height: 1123 });
    await expect(list(page).locator('tbody tr')).toHaveCount(before.length);
    for (const host of before) {
      await expect(list(page).getByRole('cell', { name: host, exact: true })).toBeVisible();
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ media: null });
    await expect(cards(page)).toHaveCount(before.length);
    expect(await hosts()).toEqual(before);

    // And a real one.
    await page.pdf({ format: 'A4' });
    await expect(cards(page)).toHaveCount(before.length);
    expect(await hosts()).toEqual(before);
  });

  // Four and not five since the cards have a line to select them all, which takes 45 px.
  test('four whole hosts are on the first screen, and no box scrolls sideways', async ({
    page,
  }) => {
    await openCards(page);
    const ends = await cards(page).evaluateAll((all) =>
      all.map((li) => li.getBoundingClientRect().bottom)
    );
    expect(ends.filter((end) => end <= 844).length).toBeGreaterThanOrEqual(4);
    const sideways = await list(page).evaluate((el) =>
      [el, ...el.querySelectorAll('*')]
        .filter((box) => ['auto', 'scroll'].includes(getComputedStyle(box).overflowX))
        .filter((box) => box.scrollWidth > box.clientWidth)
        .map((box) => `${box.tagName} holds ${box.scrollWidth} in ${box.clientWidth}`)
    );
    expect(sideways).toEqual([]);
  });

  test('a card is high enough for a finger, and about 68 px on a host in error', async ({
    page,
  }) => {
    await openCards(page);
    const every = await heightsOf(page);
    expect(every).toHaveLength(50);
    expect(Math.min(...every)).toBeGreaterThanOrEqual(44);

    await openCards(page, '/hosts?state=error');
    const failing = await heightsOf(page);
    expect(failing.length).toBeGreaterThan(0);
    expect(Math.min(...failing)).toBeGreaterThanOrEqual(60);
    expect(Math.max(...failing)).toBeLessThanOrEqual(76);
  });
});
