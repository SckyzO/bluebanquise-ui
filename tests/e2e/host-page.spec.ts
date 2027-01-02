import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { boxes, scrollWidths } from './helpers';

// The new host page at /hosts/:name. What the unit tests cannot say: a reload, real widths, and
// where the focus lands in a real browser.

// A link of the row of section links: a section is a route, the current link is aria-current.
const box = async (l: Locator) => (await l.boundingBox())!;

/** A card, or a part of the page, by its name. */
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });

const bottom = (b: { y: number; height: number }) => b.y + b.height;

const tab = (page: Page, name: string) =>
  page
    .getByRole('navigation', { name: 'Host sections' })
    .getByRole('link', { name: new RegExp(`^${name}`) });

/**
 * The header of host `name`'s page. Cosmos's PageHeader is no landmark and has no name, so it is
 * the nearest box around the page's h1 that also holds the Actions menu, the last of the h1's
 * ancestors that do in document order. What the page draws under it stays out, such as the Back to
 * production card's own Probe now on the Overview.
 */
const header = (page: Page, name: string) =>
  page
    .getByRole('heading', { name, level: 1 })
    .locator('xpath=ancestor::div')
    .filter({ has: page.getByRole('button', { name: /^Actions/ }) })
    .last();

test('Add note… keeps the lines of a note, and Enter sends it', async ({ page }) => {
  await page.goto('/hosts/c017/journal');
  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: /^Add note…/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('textbox')).toBeFocused();
  await page.keyboard.type('fan 3 swapped');
  await page.keyboard.press('Shift+Enter');
  await page.keyboard.type('to watch until Monday');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  const note = page
    .getByRole('list', { name: 'Journal of c017' })
    .getByRole('listitem')
    .filter({ hasText: 'fan 3 swapped' });
  await expect(note).toBeVisible();
  expect(await note.innerText()).toContain('fan 3 swapped\nto watch until Monday');
});

test('a note on c017 shows with jdoe, and is gone after a reload', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  const journal = page.getByRole('region', { name: 'Journal', exact: true });
  await journal.getByLabel('Add a note for the team').fill('swapped the fan, watching it');
  await journal.getByRole('button', { name: 'Add', exact: true }).click();
  const note = journal.getByRole('listitem').filter({ hasText: 'swapped the fan, watching it' });
  await expect(note).toBeVisible();
  await expect(note).toContainText('NOTE');
  await expect(note).toContainText('jdoe');

  // The store lives in the tab: a reload is a fresh simulated store.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(page.getByText('swapped the fan, watching it')).toHaveCount(0);
});

test('the header says the verdict and why', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await expect(page.getByText('Out of production: 2 to fix')).toBeVisible();
  await expect(page.getByText(/Kernel errors \(dmesg\) failed/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Open in Loki' }).click();
  await expect(page.getByText(/^Would open /)).toBeVisible();
});

test('a logbook entry written from the Journal shows its part and ticket', async ({ page }) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  const journal = page.getByRole('region', { name: 'Journal', exact: true });
  await journal.getByLabel('Kind of line').selectOption({ label: 'Logbook entry' });
  const field = journal.getByLabel('What was done');
  await field.fill('PSU swapped');
  await journal.getByRole('button', { name: 'Add', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Add a logbook entry for c017' });
  await expect(dialog.getByLabel('What was done')).toHaveValue('PSU swapped');
  await dialog.getByLabel('Part').fill('PSU');
  await dialog.getByLabel('Ticket or RMA').fill('RMA-1');
  await dialog.getByRole('button', { name: 'Add entry', exact: true }).click();
  const line = journal.getByRole('listitem').filter({ hasText: 'PSU swapped' });
  await expect(line).toBeVisible();
  await expect(line).toContainText('LOGBOOK');
  // Each field by itself, whatever joins them. The rendered text keeps the ticket apart from the
  // time after it, which the bare text content runs into ("RMA-14 seconds ago").
  await expect(line).toContainText(/\bpart PSU\b/, { useInnerText: true });
  await expect(line).toContainText(/\bticket RMA-1\b/, { useInnerText: true });
  await expect(field).toHaveValue('');
});

test('the field of the Journal and that of a logbook entry grow with a long text', async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  const journal = page.getByRole('region', { name: 'Journal', exact: true });
  await journal.getByLabel('Kind of line').selectOption({ label: 'Logbook entry' });
  const whole = (field: Locator) => field.evaluate((el) => el.scrollHeight <= el.clientHeight);
  const field = journal.getByLabel('What was done');
  const height = async (of: Locator) => (await of.boundingBox())!.height;
  // Empty, as high as the kind beside it.
  expect(await height(field)).toBe(await height(journal.getByLabel('Kind of line')));
  const text = 'PSU 2 swapped, the fan of the first one was blocked by a cable. '.repeat(2).trim();
  await field.fill(text);
  expect(await height(field)).toBeGreaterThan(50);
  expect(await whole(field)).toBe(true);
  await field.press('Enter');
  const done = page.getByRole('dialog').getByLabel('What was done');
  await expect(done).toHaveValue(text);
  expect(await whole(done)).toBe(true);
  // Past eight lines it scrolls, and Add entry stays in view.
  await done.fill('x'.repeat(1000));
  expect(await whole(done)).toBe(false);
  await expect(page.getByRole('button', { name: 'Add entry' })).toBeInViewport();
});

// Bookmarks and links shared in tickets carry ?tab=: they land on the section, and replace the
// entry, so Back goes to the page before.
test('a bookmarked ?tab=probes link lands on /probes, replacing its entry', async ({ page }) => {
  await page.goto('/hosts');
  await page.goto('/hosts/c017?tab=probes&range=6h');
  await expect(page).toHaveURL(/\/hosts\/c017\/probes\?range=6h$/);
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page).toHaveURL(/\/hosts$/);
});

test('a bookmarked ?tab=events link lands on the Journal', async ({ page }) => {
  await page.goto('/hosts/c001?tab=events');
  await expect(page).toHaveURL(/\/hosts\/c001\/journal$/);
  await expect(tab(page, 'Journal')).toHaveAttribute('aria-current', 'page');
  // The Journal section itself, with its filter, not only the Actions region under it.
  const section = page.locator('[data-host-section="journal"]');
  const journal = section.getByRole('region', { name: 'Journal', exact: true });
  await expect(journal).toBeVisible();
  await expect(journal.getByRole('radiogroup', { name: 'Show' })).toBeVisible();
  await expect(section.getByRole('region', { name: 'Actions', exact: true })).toBeVisible();
});

test("on c017, take over mlefevre's claim (it asks first), then let it go, then take it again", async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  // The seeded claim is 20 minutes old: just after midnight, its time carries the day.
  await expect(
    page.getByText(/^Assigned to mlefevre since (\d+ [A-Z][a-z]{2} )?\d\d:\d\d/)
  ).toBeVisible();

  await page.getByRole('button', { name: 'Reassign…', exact: true }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText(
    /c017 has been assigned to mlefevre since (\d+ [A-Z][a-z]{2} )?\d\d:\d\d\. Reassign it to you\?/
  );
  await ask.getByRole('button', { name: 'Reassign', exact: true }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByText(/^Assigned to you since \d\d:\d\d/)).toBeVisible();
  // The line's one button, now "Unassign", has the focus back from the confirmation.
  const done = page.getByRole('button', { name: 'Unassign', exact: true });
  await expect(done).toBeFocused();

  await done.click();
  await expect(page.getByText(/^Assigned to /)).toHaveCount(0);
  const onIt = page.getByRole('button', { name: 'Assign to me', exact: true });
  await expect(onIt).toBeFocused();
  await onIt.click();
  await expect(page.getByText(/^Assigned to you since \d\d:\d\d/)).toBeVisible();
  await expect(done).toBeFocused();
});

test('/probes survives a reload, and All 10 opens it', async ({ page }) => {
  await page.goto('/hosts/c017/probes');
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-current', 'page');
  await page.reload();
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-current', 'page');

  await page.goto('/hosts/c017');
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-current', 'page');
  await page.getByRole('link', { name: 'All 10' }).click();
  await expect(page).toHaveURL(/\/hosts\/c017\/probes$/);
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-current', 'page');
  // A change of section within the host leaves the focus on the row's link, and the page at the top.
  await expect(tab(page, 'Probes')).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  await page.goBack();
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-current', 'page');
  await expect(tab(page, 'Overview')).toBeFocused();
});

test('a group of the probe sources lights the checks it gives, by pointer and keyboard', async ({
  page,
}) => {
  await page.goto('/hosts/g042/probes');
  const card = page.getByRole('region', { name: 'Where the probes come from' });
  await expect(card.getByText('rack_g03 wins')).toBeVisible();
  const lit = page
    .getByRole('group', { name: 'Probes', exact: true })
    .getByRole('listitem')
    .filter({ hasText: 'Highlighted' });
  await expect(lit).toHaveCount(0);

  await card.getByText('rack_g03', { exact: true }).hover();
  await expect(lit).toHaveCount(1);
  await expect(lit).toContainText('Filesystem usage');
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(lit).toHaveCount(0);

  // From the last group's link, Shift+Tab goes up to the one before, os_rocky9, which gives no check.
  // The focus scrolls the page under a pointer at rest: the group it brings there lights nothing.
  await card.getByRole('link', { name: '16 hosts of rack_g03' }).focus();
  await expect(lit).toContainText('Filesystem usage');
  await page.keyboard.press('Shift+Tab');
  await expect(card.getByRole('link', { name: '488 hosts of os_rocky9' })).toBeFocused();
  await expect(lit).toHaveCount(0);
});

test('the probe sources are 34 rem wide beside the list, and as wide as the list under it', async ({
  page,
}) => {
  const list = page.getByRole('region', { name: 'Probes', exact: true });
  const card = page.getByRole('region', { name: 'Where the probes come from' });
  const places = async () => {
    await expect(card).toBeVisible();
    const [l, c] = await boxes(page, list, card);
    return { list: l, card: c };
  };

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto('/hosts/g042/probes');
  const wide = await places();
  expect(wide.card.y).toBe(wide.list.y);
  expect(wide.card.width).toBe(34 * 16);

  await page.setViewportSize({ width: 1280, height: 1080 });
  await page.reload();
  const narrow = await places();
  expect(narrow.card.y).toBeGreaterThan(narrow.list.y + narrow.list.height);
  expect(narrow.card.x).toBe(narrow.list.x);
  expect(narrow.card.width).toBe(narrow.list.width);
});

test('a ctrl-click on Logs opens a new page, and this one stays on the Overview', async ({
  page,
  context,
}) => {
  await page.goto('/hosts/c017');
  const opened = context.waitForEvent('page');
  await tab(page, 'Logs').click({ modifiers: ['Control'] });
  const other = await opened;
  await other.waitForURL(/\/hosts\/c017\/logs$/);
  await expect(page).toHaveURL(/\/hosts\/c017$/);
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-current', 'page');
});

// A chart leaves out a reference line that falls outside its scale: only a real render says the
// lines are there. The demo's memory rule covers mg1 and leaves the compute nodes out.
for (const { host, memory } of [
  { host: 'c004', memory: 0 },
  { host: 'mg1', memory: 2 },
]) {
  const THRESHOLDS = { cpu: 0, memory, temperature: 2, powerW: 0 };

  test(`${host}'s Overview draws four charts with axes, and the thresholds of its alert rules, dashed`, async ({
    page,
  }) => {
    await page.goto(`/hosts/${host}`);
    const metrics = page.getByRole('region', { name: 'Metrics', exact: true });
    for (const [name, count] of [
      ['Load (1 min)', THRESHOLDS.cpu],
      ['Memory used', THRESHOLDS.memory],
      ['Temperature', THRESHOLDS.temperature],
      ['Power (BMC)', THRESHOLDS.powerW],
    ] as const) {
      const chart = metrics.getByLabel(`${name}, last 30 minutes`);
      await expect(chart, name).toBeVisible();
      await expect(chart.locator('.recharts-yAxis'), name).toHaveCount(1);
      await expect(chart.locator('.recharts-xAxis'), name).toHaveCount(1);
      const lines = chart.locator('.recharts-reference-line line');
      await expect(lines, name).toHaveCount(count);
      for (const line of await lines.all()) {
        await expect(line, name).toHaveAttribute('stroke-dasharray', '6 4');
      }
    }
    await expect(metrics.getByText('warning 75 °C, critical 85 °C')).toBeVisible();
    await expect(metrics.getByText('warning 90 %, critical 95 %')).toHaveCount(
      memory === 0 ? 0 : 1
    );
  });

  test(`${host}'s Metrics section draws four charts with axes, and the thresholds of its alert rules`, async ({
    page,
  }) => {
    await page.goto(`/hosts/${host}/metrics`);
    for (const [key, count] of Object.entries(THRESHOLDS)) {
      const card = page.locator(`[data-metric="${key}"]`);
      await expect(card.locator('.recharts-yAxis'), key).toHaveCount(1);
      await expect(card.locator('.recharts-xAxis'), key).toHaveCount(1);
      await expect(card.getByText(/^min .+ · avg .+ · max .+$/), key).toBeVisible();
      await expect(card.locator('.recharts-reference-line'), key).toHaveCount(count);
      await expect(card.locator('.recharts-reference-area'), key).toHaveCount(count);
      // The time axis reads round 5 minutes over the default 30.
      const ticks = card.locator('.recharts-xAxis-tick-labels .recharts-cartesian-axis-tick-value');
      // Half an hour holds five or six round 5 minutes; a 1012 px card shows them all.
      expect(await ticks.count(), key).toBeGreaterThanOrEqual(4);
      for (const text of await ticks.allTextContents()) expect(text, key).toMatch(/^\d\d:\d[05]$/);
    }
    await expect(page.locator('[data-metric="memory"]')).toContainText(
      memory === 0
        ? 'No alert threshold to draw for this host'
        : /(Pending|Firing) HostOutOfMemory, warning, /
    );
    // The tooltip still says the full time of the point under the pointer.
    // Below the header, the tiles and the links row: hover scrolls it into view first.
    await page.locator('[data-metric="cpu"] .recharts-surface').first().hover();
    await expect(
      page.locator('[data-metric="cpu"] .recharts-tooltip-wrapper [role="status"]')
    ).toHaveText(/^\d\d:\d\d:\d\d/);
  });
}

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('a sub-page has no horizontal scroll, and its header shows the state badge', async ({
    page,
  }) => {
    await page.goto('/hosts/c017/probes');
    await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= 390),
      'no sideways scroll'
    ).toBe(true);
    await expect(page.getByText('Out of production: 2 to fix')).toBeInViewport({ ratio: 1 });
  });

  test('every section has no horizontal scroll, and the verdict and the header buttons are visible', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
    // The verdict and Open in are in the page.
    await expect(page.getByText('Out of production: 2 to fix')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Open in Loki' })).toBeInViewport({ ratio: 1 });
    const sections = [
      'Overview',
      'Probes',
      'Metrics',
      'Jobs',
      'Journal',
      'Logs',
      'Console',
      'Inventory',
    ];
    for (const name of sections) {
      await tab(page, name).click();
      await expect(tab(page, name)).toHaveAttribute('aria-current', 'page');
      // The page itself never scrolls sideways: the row of links scrolls inside its own box.
      const wide = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('html');
        for (let el = document.querySelector('main'); el; el = el.parentElement) {
          if (el.scrollWidth > window.innerWidth) out.push(el.tagName.toLowerCase());
        }
        return out;
      });
      expect(wide, `${name}: elements wider than the screen`).toEqual([]);
      // The header is above the row: a click on a link may have scrolled it out of sight.
      await page
        .getByRole('heading', { name: 'c017', level: 1 })
        .evaluate((h) => h.scrollIntoView());
      for (const button of ['Probe now', 'Power', 'Actions']) {
        await expect(
          header(page, 'c017').getByRole('button', { name: new RegExp(`^${button}`) }),
          `${name}: ${button}`
        ).toBeInViewport({ ratio: 1 });
      }
    }
  });

  test("c330's tiles are one column, the card is under the links row, and c211's tiles do not clip", async ({
    page,
  }) => {
    await page.goto('/hosts/c330');
    await expect(page.getByRole('region', { name: 'Probes', exact: true })).toBeVisible();
    const [todo, nav, ...four] = await boxes(
      page,
      page.getByRole('region', { name: 'Back to production', exact: true }),
      page.getByRole('navigation', { name: 'Host sections' }),
      ...tileCards(page)
    );
    expect(new Set(four.map((b) => Math.round(b.y))).size, 'four rows').toBe(4);
    expect(new Set(four.map((b) => Math.round(b.x))).size, 'one column').toBe(1);
    expect(todo.y).toBeGreaterThanOrEqual(nav.y + nav.height - 1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);

    expect(await brokenLabels(page), 'c330 labels whole').toEqual([]);

    // One column of cards, in the reading order.
    const cards = await boxes(
      page,
      ...['Back to production', 'Probes', 'Jobs', 'Identity', 'Metrics', 'Journal', 'Logs'].map(
        (name) => region(page, name)
      )
    );
    expect(new Set(cards.map((b) => Math.round(b.x))).size, 'one column of cards').toBe(1);
    for (const [i, b] of cards.slice(1).entries()) {
      expect(b.y, `card ${i + 1} under the one before`).toBeGreaterThanOrEqual(bottom(cards[i]!));
    }
    await page.goto('/hosts/c211');
    await expect(page.getByRole('region', { name: 'Systems' })).toBeVisible();
    for (const n of TILE_NAMES) expect(await clippedIn(tileOf(page, n)), n).toEqual([]);
  });
});

/**
 * The header of c017 at a desktop width: the name, then the inventory under it, from the name's x;
 * the controls end the first line; the meta (the verdict badge, why, the claim line, Open in) is a
 * line of its own under both, from the name's x, and Open in ends where the controls end. On a 1340
 * px screen the meta is too long for one line: Open in alone goes to the next one, at its end.
 */
async function expectColumns(page: Page, oneLine: boolean) {
  const middle = (b: { y: number; height: number }) => b.y + b.height / 2;
  const controls = header(page, 'c017');
  const [name, inventory, badge, probe, actions, why, claim, openIn] = await boxes(
    page,
    page.getByRole('heading', { name: 'c017', level: 1 }),
    page.getByText(/^fn_compute · .* · rack r01 · /),
    // The badge itself, around its text: its icon comes first.
    page.getByText('Out of production: 2 to fix', { exact: true }).locator('xpath=..'),
    controls.getByRole('button', { name: /^(Probe now|Probing…)$/ }),
    controls.getByRole('button', { name: /^Actions/ }),
    page.getByText(/^Kernel errors \(dmesg\) failed .*; drained by supervision$/),
    page.getByRole('button', { name: /^(Assign to me|Unassign|Reassign…)$/ }),
    page.getByRole('button', { name: 'Open in Alertmanager' })
  );
  expect(Math.abs(inventory.x - name.x), 'the inventory at the name').toBeLessThan(2);
  expect(inventory.y, 'the inventory under the name').toBeGreaterThanOrEqual(
    name.y + name.height - 1
  );
  expect(probe.y, 'the controls on the first line').toBeLessThan(name.y + name.height);
  expect(Math.abs(badge.x - name.x), 'the badge at the name').toBeLessThan(2);
  expect(badge.y, 'the meta under the inventory').toBeGreaterThanOrEqual(
    inventory.y + inventory.height - 1
  );
  expect(badge.y, 'the meta under the controls').toBeGreaterThanOrEqual(
    actions.y + actions.height - 1
  );
  for (const [what, b] of [
    ['why', why],
    ['claim', claim],
    ...(oneLine ? ([['Open in', openIn]] as const) : []),
  ] as const) {
    expect(Math.abs(middle(b) - middle(badge)), `${what} on the meta's line`).toBeLessThan(6);
  }
  if (!oneLine) {
    expect(openIn.y, 'Open in on the next line').toBeGreaterThanOrEqual(badge.y + badge.height - 1);
    expect(openIn.y, 'Open in one line down, no more').toBeLessThan(badge.y + 2 * badge.height + 8);
  }
  expect(
    Math.abs(openIn.x + openIn.width - (actions.x + actions.width)),
    'Open in ends under the controls'
  ).toBeLessThan(2);
}

test("at 390 px, a section picked from the Overview keeps its link in the row's view", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/hosts/c017');
  const nav = page.getByRole('navigation', { name: 'Host sections' });
  await nav.getByRole('link', { name: /^Inventory/ }).click();
  await expect(page).toHaveURL(/\/hosts\/c017\/inventory/);
  const link = page.getByRole('navigation', { name: 'Host sections' }).getByRole('link', {
    name: /^Inventory/,
  });
  await expect(link).toBeFocused();
  const [l, n] = await boxes(page, link, page.getByRole('navigation', { name: 'Host sections' }));
  expect(l.x, 'the link starts inside the row').toBeGreaterThanOrEqual(n.x - 1);
  expect(l.x + l.width, 'the link ends inside the row').toBeLessThanOrEqual(n.x + n.width + 1);
});

test('at 390 px, Back and Forward bring the link of the section into the row', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/hosts/c017');
  const nav = page.getByRole('navigation', { name: 'Host sections' });
  const inRow = async (name: RegExp) => {
    const link = nav.getByRole('link', { name });
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect
      .poll(async () => {
        const [l, n] = await boxes(page, link, nav);
        return l.x >= n.x - 1 && l.x + l.width <= n.x + n.width + 1;
      })
      .toBe(true);
  };
  await nav.getByRole('link', { name: /^Inventory/ }).click();
  await inRow(/^Inventory/);
  // Nothing scrolls the row but the page itself: no click on a link here.
  await page.goBack();
  await inRow(/^Overview/);
  await page.goForward();
  await inRow(/^Inventory/);
});

for (const width of [1340, 1920, 2560]) {
  test.describe(`the header at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });

    test('is the page header every page has: the name, the inventory, then the badge, why, the claim and Open in', async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
      await expect(
        page.getByRole('button', { name: /^(Assign to me|Unassign|Reassign…)$/ })
      ).toBeVisible();
      await expectColumns(page, width > 1340);
    });
  });
}

test.describe('at 1920 px', () => {
  test.use({ viewport: { width: 1920, height: 1000 } });

  test("on a sub-page the header is the Overview's, and the next line comes under the links row", async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const h1 = page.getByRole('heading', { name: 'c017', level: 1 });
    await expect(h1).toBeVisible();
    const box = async (l: Locator) => (await l.boundingBox())!;
    const there = await box(h1);
    await page.goto('/hosts/c017/logs');
    await expect(h1).toBeVisible();
    expect(await box(h1)).toEqual(there);
    await expect(page.getByRole('button', { name: 'Open in Grafana' })).toBeVisible();
    await expect(page.getByText(/^fn_compute · .* · rack r01 · /)).toBeVisible();
    const [next, links] = await boxes(
      page,
      page.locator('[data-next-line]'),
      page.getByRole('navigation', { name: 'Host sections' })
    );
    expect(next.y, 'the next line under the links').toBeGreaterThanOrEqual(
      links.y + links.height - 1
    );
  });

  test("the host's h1 sits and reads like the Hosts page's", async ({ page }) => {
    const read = async (path: string) => {
      await page.goto(path);
      const h1 = page.getByRole('heading', { level: 1 });
      await expect(h1).toBeVisible();
      const b = (await h1.boundingBox())!;
      const style = await h1.evaluate((el) => {
        const s = getComputedStyle(el);
        return `${s.fontSize} ${s.fontWeight}`;
      });
      return { x: Math.round(b.x), y: Math.round(b.y), style };
    };
    const hosts = await read('/hosts');
    expect(await read('/hosts/c004')).toEqual(hosts);
    expect(await read('/hosts/c004/probes')).toEqual(hosts);
  });
});

for (const width of [1920, 2560]) {
  test.describe(`the top at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });

    for (const host of ['c004', 'c017']) {
      test(`${host}: the header, the tiles and the links row stay put from one section to another`, async ({
        page,
      }) => {
        await page.goto(`/hosts/${host}`);
        await expect(page.getByRole('region', { name: 'Probes', exact: true })).toBeVisible();
        const top = {
          header: page.getByRole('heading', { level: 1 }),
          tiles: page.getByRole('region', { name: 'Systems' }),
          links: page.getByRole('navigation', { name: 'Host sections' }),
        };
        const where = async () => {
          const places = await boxes(page, top.header, top.tiles, top.links);
          const [header, tiles, links] = places.map((b) => [b.x, b.y, b.width].map(Math.round));
          return { header, tiles, links };
        };
        // The scrollbar's room in <main>, and whether the section is long enough to scroll.
        const scroll = () =>
          page.locator('main').evaluate((el) => ({
            room: (el as HTMLElement).offsetWidth - el.clientWidth,
            scrolls: el.scrollHeight > el.clientHeight,
          }));
        const overview = await where();
        // Every sub-page of the links row, read from its links, so a new section is in the loop
        // too. The Overview is the host's own URL, with no sub-page.
        const sections = (
          await top.links
            .getByRole('link')
            .evaluateAll((links) =>
              links.map((a) => new URL((a as HTMLAnchorElement).href).pathname.split('/')[3])
            )
        ).filter((s) => s !== undefined);
        expect(sections).toEqual(
          expect.arrayContaining([
            'probes',
            'metrics',
            'jobs',
            'journal',
            'logs',
            'console',
            'inventory',
          ])
        );
        const short: string[] = [];
        for (const name of sections) {
          const link = top.links.locator(`a[href^="/hosts/${host}/${name}"]`);
          await link.click();
          await expect(link).toHaveAttribute('aria-current', 'page');
          await expect(page.locator(`[data-host-section="${name}"]`)).toBeVisible();
          await expect(top.tiles).toBeVisible();
          expect(await where(), name).toEqual(overview);
          // A long section has a scrollbar and a short one none: the page keeps the scrollbar's
          // room either way, so the top keeps its width whatever the section.
          const { room, scrolls } = await scroll();
          expect(room, `${name}: the scrollbar's room`).toBeGreaterThan(0);
          if (!scrolls) short.push(name);
        }
        // Only a section with no scrollbar of its own shows that the room is kept.
        expect(short.length, 'a section short enough not to scroll').toBeGreaterThan(0);
        expect(
          await page.locator('main').evaluate((el) => getComputedStyle(el).scrollbarGutter)
        ).toBe('stable');
      });
    }
  });
}

for (const width of [1280, 1440]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });

    test(`two columns, no card over another, nothing clipped, right cards at least 18rem`, async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      const overview = page.locator('[data-host-section="overview"]');
      // The system tiles are a full-width row above the two columns, not a card of either.
      const cards = overview.locator(
        'xpath=.//*[contains(concat(" ", @class, " "), " rounded-2xl ")][not(ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")])][not(ancestor::section[@aria-labelledby="system-tiles-title"])]'
      );
      await expect(cards.first()).toBeVisible();
      const n = await cards.count();
      expect(n).toBeGreaterThan(6);
      const places = await boxes(page, ...(await cards.all()));
      // Two columns: the cards start at two distinct left edges.
      const lefts = [...new Set(places.map((b) => Math.round(b.x)))];
      expect(lefts.length, `left edges ${lefts.join(', ')}`).toBeGreaterThanOrEqual(2);
      // No card over another.
      for (const [i, a] of places.entries()) {
        for (const [j, b] of places.slice(i + 1).entries()) {
          const apart =
            a.y + a.height <= b.y + 1 ||
            b.y + b.height <= a.y + 1 ||
            a.x + a.width <= b.x + 1 ||
            b.x + b.width <= a.x + 1;
          expect(apart, `card ${i} and card ${i + 1 + j} must not overlap`).toBe(true);
        }
      }
      // The right column's cards: the ones at the rightmost left edge, 18rem (288 px) at least.
      const rightEdge = Math.max(...lefts);
      const right = places.filter((b) => Math.round(b.x) === rightEdge);
      expect(right.length).toBeGreaterThan(1);
      for (const b of right) expect(b.width).toBeGreaterThanOrEqual(288);
      // Nothing clipped: no card reaches past the screen, and none holds a child wider than itself.
      for (const b of places) expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
      const clipped = await cards.evaluateAll((els) =>
        els
          .filter((el) => el.scrollWidth > el.clientWidth + 1)
          .map((el) => el.querySelector('h2,h3')?.textContent ?? '?')
      );
      expect(clipped).toEqual([]);
    });

    test('the four system tiles sit above the columns, in the grid rows of the width, none clipped', async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      const tiles = page.getByRole('region', { name: 'Systems' });
      await expect(tiles).toBeVisible();
      for (const name of ['Supervision', 'Slurm', 'Power', 'Alerts']) {
        await expect(tiles.getByText(name, { exact: true })).toBeVisible();
      }
      const firstCard = page
        .locator('[data-host-section="overview"]')
        .locator(
          'xpath=.//*[contains(concat(" ", @class, " "), " rounded-2xl ")][not(ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")])][not(ancestor::section[@aria-labelledby="system-tiles-title"])]'
        )
        .first();
      const [row, first, ...four] = await boxes(page, tiles, firstCard, ...tileCards(page));
      expect(row.x + row.width).toBeLessThanOrEqual(width + 0.5);
      // The tiles are one row at both widths, and end above the first column's first card.
      expect(new Set(four.map((b) => b.y)).size).toBe(1);
      expect(row.y + row.height).toBeLessThanOrEqual(first.y + 0.5);
      // The visually hidden h2 is a 1 px box by design: it is not what clips.
      const clipped = await tiles.evaluate((el) =>
        [...el.querySelectorAll('*:not(.sr-only)')]
          .filter((c) => c.scrollWidth > c.clientWidth + 1)
          .map((c) => c.tagName)
      );
      expect(clipped).toEqual([]);
    });

    test('the links row is under the tiles, then two equal columns, then Journal and Logs in a row', async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      await expect(region(page, 'Probes')).toBeVisible();
      const [tiles, nav, todo, probes, metrics, journal, logs] = await boxes(
        page,
        region(page, 'Systems'),
        page.getByRole('navigation', { name: 'Host sections' }),
        ...['Back to production', 'Probes', 'Metrics', 'Journal', 'Logs'].map((name) =>
          region(page, name)
        )
      );
      expect(nav.y, 'the links row under the tiles').toBeGreaterThanOrEqual(
        tiles.y + tiles.height - 1
      );
      expect(todo.y, 'the card under the links row').toBeGreaterThanOrEqual(nav.y + nav.height - 1);
      expect(Math.abs(todo.x - tiles.x), 'the card at the tiles x').toBeLessThanOrEqual(1);
      expect(Math.abs(todo.y - metrics.y), 'the measures beside the card').toBeLessThanOrEqual(1);
      expect(Math.abs(todo.width - metrics.width)).toBeLessThanOrEqual(1);
      expect(metrics.x).toBeGreaterThanOrEqual(todo.x + todo.width);
      expect(Math.abs(probes.x - todo.x)).toBeLessThanOrEqual(1);
      expect(journal.y, 'the row under the columns').toBeGreaterThanOrEqual(
        metrics.y + metrics.height
      );
      expect(Math.abs(journal.x - todo.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(logs.x - metrics.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(logs.y - journal.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(bottom(logs) - bottom(journal))).toBeLessThanOrEqual(1);
    });
  });
}

// Whether a tile has a descendant wider than itself: a clipped word.
const clippedIn = (l: Locator) =>
  l.evaluate((el) =>
    [...el.querySelectorAll('*')]
      .filter((c) => c.scrollWidth > c.clientWidth + 1)
      .map((c) => `${c.tagName} ${c.scrollWidth}>${c.clientWidth}: ${c.textContent?.slice(0, 40)}`)
  );

// The tiles whose label breaks inside a word, or runs over one line: a label is a word or two, whole.
const brokenLabels = (page: Page) =>
  page.getByRole('region', { name: 'Systems' }).evaluate((el) =>
    [...el.querySelectorAll('span.uppercase > bdi')]
      .map((b) => b.parentElement!)
      .filter((label) => {
        const style = getComputedStyle(label);
        const line = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.5;
        return (
          label.getBoundingClientRect().height > line * 1.5 ||
          label.scrollWidth > label.clientWidth + 1
        );
      })
      .map((label) => label.textContent)
  );

const TILE_NAMES = ['Supervision', 'Slurm', 'Power', 'Alerts'];
const tileOf = (page: Page, name: string) =>
  page.getByRole('region', { name: 'Systems' }).getByRole('group', { name });
// The group is the tile's cell: its first child is the card.
const tileCards = (page: Page) =>
  TILE_NAMES.map((n) => tileOf(page, n).locator('xpath=./*').first());

/** Whether the Jobs table of a host scrolls sideways: its Runtime column is cut off. */
const jobsScrollsSideways = (page: Page, host: string) =>
  page.getByRole('table', { name: `Jobs on ${host}` }).evaluate((table) => {
    for (let el: Element | null = table; el; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflowX !== 'visible') {
        return true;
      }
    }
    return false;
  });

for (const { width, height } of [
  { width: 390, height: 844 },
  { width: 1366, height: 768 },
  { width: 1920, height: 800 },
]) {
  test(`Prometheus down before the page opens: each metric says why, in its place, at ${width} px`, async ({
    page,
  }) => {
    await page.goto('/hosts?director=1');
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Stop Prometheus' }).click();
    await expect(director.getByRole('button', { name: 'Start Prometheus' })).toBeVisible();
    await director.getByRole('button', { name: 'Close' }).click();
    // In the page, without a reload: that would start the simulator again. c001 is well: its left
    // column is short, and the card has its least height.
    await page.getByRole('textbox', { name: /^Search the/ }).fill('c001');
    await page.getByRole('main').getByRole('link', { name: 'c001', exact: true }).click();
    await page.setViewportSize({ width, height });
    const metrics = page.getByRole('region', { name: 'Metrics', exact: true });
    const reasons = metrics.getByText(/Prometheus (does|did) not answer/);
    await expect(reasons).toHaveCount(4);
    const [card, ...found] = await boxes(
      page,
      metrics,
      ...(await reasons.all()),
      ...(await metrics.getByRole('heading', { level: 3 }).all())
    );
    const ends = [...found.slice(5).map((b) => b.y), card.y + card.height];
    found.slice(0, 4).forEach((b, i) => {
      expect(b.y + b.height, `reason ${i}`).toBeLessThanOrEqual(ends[i]!);
    });
  });
}

// A narrow card leaves out the partition, and its table still shows its last column.
for (const { width, columns } of [
  { width: 1280, columns: 5 },
  { width: 1366, columns: 5 },
  { width: 1440, columns: 5 },
  { width: 1920, columns: 5 },
  { width: 2560, columns: 6 },
]) {
  test(`c004's Jobs table shows its ${columns} columns whole at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1440 });
    await page.goto('/hosts/c004');
    const table = page.getByRole('table', { name: 'Jobs on c004' });
    await expect(table.getByRole('columnheader')).toHaveCount(columns);
    expect(await jobsScrollsSideways(page, 'c004')).toBe(false);
  });
}

test("c004's Jobs cells keep their text inside, and a clipped one carries its full text as a title", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 1440 });
  await page.goto('/hosts/c004');
  const row = page.getByRole('table', { name: 'Jobs on c004' }).locator('tbody tr').first();
  await expect(row).toBeVisible();
  const cells = await row.locator('td').count();
  expect(cells).toBe(5);
  // The first three columns carry text: each has a title equal to its text.
  for (let i = 0; i < 3; i++) {
    const text = row.locator('td').nth(i).locator('> span');
    expect(await text.getAttribute('title'), `column ${i}`).toBe(await text.textContent());
  }
  // Long values, as a job id of 8 digits or a long name would be.
  const long = ['12345678', 'openfoam_les_restart', 'adupont_longname'];
  const crossing = await row.evaluate((tr, values) => {
    const out: string[] = [];
    values.forEach((v, i) => {
      const cell = tr.querySelectorAll('td')[i]!;
      const text = cell.firstElementChild as HTMLElement;
      text.textContent = v;
      const [t, c] = [text.getBoundingClientRect(), cell.getBoundingClientRect()];
      if (t.right > c.right + 0.5) out.push(`${i}: ${v}`);
    });
    return out;
  }, long);
  expect(crossing, 'text crossing its cell').toEqual([]);
});

/** What is wider than the screen, from `main` up. */
const wider = (page: Page) =>
  page.evaluate(() => {
    const out: string[] = [];
    if (document.documentElement.scrollWidth > window.innerWidth) out.push('html');
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      if (el.scrollWidth > window.innerWidth) out.push(el.tagName.toLowerCase());
    }
    return out;
  });

for (const { width, height } of [
  { width: 1920, height: 1080 },
  { width: 2560, height: 1440 },
]) {
  test.describe(`the three columns at ${width} px`, () => {
    test.use({ viewport: { width, height } });

    // Where the measures and what happened start and end, on each host: it is the same everywhere.
    const COLUMNS = ['Metrics', 'Journal'];

    for (const host of ['c001', 'c017', 'c330', 'g042']) {
      test(`${host}: three equal columns that start and end together, at the end of the screen or under it`, async ({
        page,
      }) => {
        await page.goto(`/hosts/${host}`);
        await expect(region(page, 'Logs')).toBeVisible();
        const isOut = (await region(page, 'Back to production').count()) > 0;
        const hasGpus = host === 'g042';
        if (hasGpus) await expect(region(page, 'GPUs').getByRole('listitem')).toHaveCount(4);
        const [main, nav, first, metrics, journal, ...last] = await boxes(
          page,
          page.locator('main'),
          page.getByRole('navigation', { name: 'Host sections' }),
          region(page, isOut ? 'Back to production' : 'Probes'),
          ...COLUMNS.map((name) => region(page, name)),
          ...['Identity', hasGpus ? 'GPUs' : 'Metrics', 'Logs'].map((name) => region(page, name))
        );
        expect(first.y).toBeGreaterThanOrEqual(nav.y + nav.height - 1);
        for (const b of [metrics, journal]) {
          expect(Math.abs(b.y - first.y), 'one top').toBeLessThanOrEqual(1);
          expect(Math.abs(b.width - first.width), 'one width').toBeLessThanOrEqual(1);
        }
        expect(first.x + first.width).toBeLessThan(metrics.x);
        expect(metrics.x + metrics.width).toBeLessThan(journal.x);
        // The end of main less its padding, or lower when the left column needs more.
        const ends = last.map(bottom);
        expect(Math.max(...ends)).toBeGreaterThanOrEqual(bottom(main) - 40);
        if (!isOut) {
          expect(Math.max(...ends) - Math.min(...ends), 'one end').toBeLessThanOrEqual(1);
        } else {
          expect(Math.abs(ends[1]! - ends[2]!), 'one end').toBeLessThanOrEqual(1);
        }
        expect(await wider(page)).toEqual([]);
      });
    }

    test('Metrics and Journal are at one height on a healthy host and on one that fails', async ({
      page,
    }) => {
      const places = [];
      for (const host of ['c001', 'c017']) {
        await page.goto(`/hosts/${host}`);
        await expect(region(page, 'Logs')).toBeVisible();
        // From the links row: the tiles above it are a line taller where they say why it is out.
        const [nav, ...found] = await boxes(
          page,
          page.getByRole('navigation', { name: 'Host sections' }),
          ...COLUMNS.map((name) => region(page, name))
        );
        places.push(found.map((b) => [b.x, b.y - bottom(nav), b.width].map(Math.round)));
      }
      expect(places[1]).toEqual(places[0]);
    });

    test('c017: the log cuts its long lines and scrolls down only', async ({ page }) => {
      await page.goto('/hosts/c017');
      const log = region(page, 'Logs').getByRole('log');
      await expect(log).toBeVisible();
      expect(
        await log.evaluate((el) => ({
          sideways: el.scrollWidth - el.clientWidth,
          cut: [...el.querySelectorAll<HTMLElement>('*')].some(
            (c) => getComputedStyle(c).textOverflow === 'ellipsis' && c.scrollWidth > c.clientWidth
          ),
        }))
      ).toEqual({ sideways: 0, cut: true });
      const [card, lines] = await boxes(page, region(page, 'Logs'), log);
      expect(bottom(lines), 'the log ends in its card').toBeLessThanOrEqual(bottom(card));
    });

    test('c017: a log of 50 lines scrolls in its card', async ({ page }) => {
      await page.goto('/hosts/c017');
      const log = region(page, 'Logs').getByRole('log');
      await expect(log).toBeVisible();
      // A host of the demo has a few lines: the same again, as many as the card asks for.
      await log.evaluate((el) => {
        // Its last child holds the lines; the first is the hidden line that Cosmos measures.
        const list = el.lastElementChild!;
        const lines = [...list.children];
        for (let i = list.children.length; i < 50; i++) {
          list.append(lines[i % lines.length]!.cloneNode(true));
        }
      });
      const hidden = await log.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
        return el.scrollTop;
      });
      expect(hidden, 'what the log scrolls').toBeGreaterThan(200);
      const [card, lines] = await boxes(page, region(page, 'Logs'), log);
      expect(bottom(lines), 'the log ends in its card').toBeLessThanOrEqual(bottom(card));
    });

    test('g042 with eight GPUs: a line each, all in the card, and charts still high enough', async ({
      page,
    }) => {
      await page.goto('/hosts/g042');
      const gpus = region(page, 'GPUs');
      await expect(gpus.getByRole('listitem')).toHaveCount(4);
      // The demo's hosts have four: the same lines again, as tight as the card draws them from five.
      await gpus.getByRole('list').evaluate((list) => {
        for (const line of [...list.children]) list.append(line.cloneNode(true));
        for (const line of list.children) {
          line.classList.remove('py-2.25');
          line.classList.add('h-7');
        }
      });
      const lines = gpus.getByRole('listitem');
      await expect(lines).toHaveCount(8);
      const [card, metrics, logs, ...eight] = await boxes(
        page,
        gpus,
        region(page, 'Metrics'),
        region(page, 'Logs'),
        ...(await lines.all())
      );
      expect(new Set(eight.map((b) => Math.round(b.x))).size, 'one column').toBe(1);
      for (const b of eight) expect(bottom(b)).toBeLessThanOrEqual(bottom(card));
      expect(Math.abs(bottom(card) - bottom(logs)), 'one end').toBeLessThanOrEqual(1);
      expect(metrics.height, '35rem at least').toBeGreaterThanOrEqual(560);
      expect(await gpus.evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(1);
    });
  });
}

// Just above the medium step: 1120 px less the sidebar, the page's padding and the scrollbar's
// room, which a host page keeps (index.css), leaves the Overview 772 px.
test.describe('at 1120 px', () => {
  test.use({ viewport: { width: 1120, height: 1000 } });

  test('the Overview is medium wide, and c211 has its four tiles in one row, none clipped', async ({
    page,
  }) => {
    await page.goto('/hosts/c211');
    const overview = page.locator('[data-host-section="overview"]');
    await expect(overview).toBeVisible();
    const { width } = await box(overview);
    expect(width).toBeGreaterThanOrEqual(768);
    expect(width).toBeLessThanOrEqual(1879);
    const tops = (await boxes(page, ...tileCards(page))).map((b) => b.y);
    expect(new Set(tops).size).toBe(1);
    for (const n of TILE_NAMES) expect(await clippedIn(tileOf(page, n)), n).toEqual([]);
  });

  test('c017: no tile label breaks inside a word', async ({ page }) => {
    await page.goto('/hosts/c017');
    await expect(page.getByRole('region', { name: 'Systems' })).toBeVisible();
    expect(await brokenLabels(page)).toEqual([]);
  });
});

// Four tiles in a row are at their narrowest here: the age of the data goes under the label.
for (const width of [1280, 1340, 1440]) {
  test(`c017: no tile label breaks inside a word at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    await page.goto('/hosts/c017');
    await expect(page.getByRole('region', { name: 'Systems' })).toBeVisible();
    expect(await brokenLabels(page)).toEqual([]);
  });
}

test('at 1920 px the age of a tile is at the end of its row, beside the icon', async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1000 });
  await page.goto('/hosts/c017');
  const tile = tileOf(page, 'Supervision');
  const [age, icon] = await boxes(page, tile.getByText(/ ago$/).first(), tile.locator('.size-10'));
  expect(icon.x - (age.x + age.width), 'the gap between the age and the icon').toBeLessThan(16);
  expect(Math.abs(age.y + age.height / 2 - (icon.y + icon.height / 2))).toBeLessThan(4);
});

test('Resume… from the card on c098 prefills the reason; once the card is gone, the h1 has the focus', async ({
  page,
}) => {
  // Resume waits for Slurm to show the node back: up to one refresh (30 s), once its slurmd has
  // registered (10 s).
  test.setTimeout(75_000);
  // c098 has one problem, the drain. Its card's Resume asks its reason, prefilled with the title
  // of that row. The result is closed at once, most often before Slurm shows the node back
  // (Resume… then has the focus again). Once the node is back the card goes, and the focus with it
  // goes to the h1.
  await page.goto('/hosts/c098');
  await expect(page.getByRole('heading', { name: 'c098', level: 1 })).toBeVisible();
  const dialog = page.getByRole('dialog');
  await page
    .getByRole('region', { name: 'Back to production', exact: true })
    .getByRole('button', { name: 'Resume…' })
    .click();
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue(/^Slurm: drained by mlefevre, $/);
  await dialog.getByRole('button', { name: 'Resume c098', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('region', { name: 'Back to production', exact: true })).toHaveCount(
    0,
    { timeout: 50_000 }
  );
  await expect(page.getByRole('heading', { name: 'c098', level: 1 })).toBeFocused();
});

// Back to production and Take out of production. The card's list and the Director's list are both
// named "Steps": the card is scoped by its heading.
const card = (page: Page) => page.getByRole('region', { name: 'Back to production', exact: true });
// The steps done are one folded line of facts, the steps left a list: each is read by its words.
// The next line, under the row of links: on every section but the Overview while the card shows.
const nextLine = (page: Page) => page.locator('[data-next-line]');
const cardDone = (page: Page) =>
  card(page)
    .getByText(/^Done:/)
    .locator('..');

/** Writes a note from step 1's button, or from the Actions menu once step 1 has no button left. */
async function writeNote(page: Page, text: string, from: 'card' | 'menu' = 'card') {
  if (from === 'card') await page.getByRole('button', { name: 'Add note…' }).click();
  else {
    await page.getByRole('button', { name: /^Actions/ }).click();
    await page.getByRole('menuitem', { name: /^Add note…/ }).click();
  }
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('textbox').fill(text);
  await dialog.getByRole('button', { name: 'Add note', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('c211 back to production: a note, then the remaining steps, followed from Logs', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/hosts/c211');
  await expect(page.getByRole('heading', { name: 'c211', level: 1 })).toBeVisible();
  // The seeded logbook entry already ticks the record. The test still writes its note, the newer
  // record, which the run's reason then takes.
  await expect(cardDone(page)).toContainText('by jdoe: DIMM B2 replaced');
  await writeNote(page, 'replaced the DIMM, memtest clean', 'menu');
  await expect(cardDone(page)).toContainText('by jdoe: replaced the DIMM, memtest clean');

  await card(page).getByRole('button', { name: 'Run the remaining steps' }).click();
  const dialog = page.getByRole('dialog');
  // The reason is prefilled from step 1's record.
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue('replaced the DIMM, memtest clean');
  await dialog.getByRole('button', { name: /^Run \d+ steps?$/ }).click();
  await expect(dialog).toBeHidden();

  // On the Overview the card holds the run's line, and the next line stays out.
  await expect(card(page).getByRole('status')).toContainText(
    /Back to production: step \d+ of \d+|c211 is back in production/
  );
  await expect(nextLine(page)).toHaveCount(0);

  // On another section the next line follows the run.
  await tab(page, 'Logs').click();
  await expect(tab(page, 'Logs')).toHaveAttribute('aria-current', 'page');
  // The run may already be over: its last line stays in the status until the state moves.
  await expect(nextLine(page).getByRole('status')).toContainText(
    /Back to production: step \d+ of \d+|c211 is back in production/
  );

  await expect(
    page.getByRole('status').filter({ hasText: 'c211 is back in production' }).first()
  ).toBeVisible({
    timeout: 45_000,
  });
  await expect(page.getByText('In production', { exact: true }).first()).toBeVisible();
  await expect(card(page)).toHaveCount(0);
});

test('c017: Run is disabled until a note is written, the record then shows "by jdoe", and the run stops at step 3 naming Kernel errors (dmesg)', async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  const run = card(page).getByRole('button', { name: 'Run the remaining steps' });
  await expect(run).toBeDisabled();
  await expect(card(page)).toContainText('Write down what was done first (step 2).');

  await writeNote(page, 'cleaned the fan filter');
  // The record is done: its fact joins the folded line of the steps done.
  await expect(cardDone(page)).toContainText('by jdoe');
  await expect(run).toBeEnabled();

  await run.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue('cleaned the fan filter');
  await dialog.getByRole('button', { name: /^Run \d+ steps?$/ }).click();
  await expect(dialog).toBeHidden();

  // Probe now finds the kernel errors still there: the run stops and says which check.
  await expect(card(page).getByRole('status')).toContainText('Kernel errors (dmesg) still fails', {
    timeout: 20_000,
  });
  await expect(card(page).getByRole('button', { name: 'Stop' })).toHaveCount(0);
});

test('c001 taken out of production, then brought back', async ({ page }) => {
  // Slurm first reads about 21 s after the world is made, then every 30 s: on a slow runner the
  // test ends about 52 s in, past the boot.
  test.setTimeout(90_000);
  await page.goto('/hosts/c001');
  await expect(page.getByRole('heading', { name: 'c001', level: 1 })).toBeVisible();
  await expect(page.getByText('In production', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: /^Take out of production…/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Reason/).fill('swapping the PSU');
  await dialog.getByRole('button', { name: 'Take out c001', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Maintenance and the end toast come at once; Slurm shows the drain at its next refresh.
  await expect(page.getByText('c001 is out of production').first()).toBeVisible();
  await expect(card(page).getByRole('list', { name: 'Steps' })).toContainText('End maintenance');
  await expect(page.getByText(/^Out of production/).first()).toBeVisible();
  await expect(cardDone(page)).toContainText('Drained', { timeout: 40_000 });
  await expect(page.getByText('Out of production: 2 to fix')).toBeVisible({ timeout: 40_000 });

  // And back: write the record, run the steps.
  await writeNote(page, 'PSU swapped');
  await card(page).getByRole('button', { name: 'Run the remaining steps' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Run \d+ steps?$/ })
    .click();
  await expect(page.getByText('c001 is back in production').first()).toBeVisible({
    timeout: 45_000,
  });
  await expect(card(page)).toHaveCount(0);
  await expect(page.getByText('In production', { exact: true }).first()).toBeVisible();
});

test('Stop from the next line: start on c211, open Journal, press Stop, then read the last step', async ({
  page,
}) => {
  test.setTimeout(60_000);
  // The run moves on the simulator's snapshots, which tick in the page. With the page's clock
  // paused from the start of the run until Stop has landed, the run holds its first step, Probe
  // now, however slow the browser is: it cannot end before Stop is pressed.
  await page.clock.install();
  await page.goto('/hosts/c211');
  await expect(page.getByRole('heading', { name: 'c211', level: 1 })).toBeVisible();
  // The seeded logbook entry ticks step 1. A newer note asks for a new pass, so the run starts
  // with Probe now.
  await writeNote(page, 'replaced the DIMM', 'menu');
  await card(page).getByRole('button', { name: 'Run the remaining steps' }).click();
  // pauseAt refuses a time already past: 5 s ahead leaves room for a slow round trip, and the
  // jump only moves the world on before the run starts.
  await page.clock.pauseAt(await page.evaluate(() => Date.now() + 5000));
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Run \d+ steps?$/ })
    .click();

  await tab(page, 'Journal').click();
  await nextLine(page).getByRole('button', { name: 'Stop' }).click();
  await page.clock.resume();
  await expect(nextLine(page).getByRole('status')).toHaveText(
    /^Stopped by you after Probe now\.$/,
    { timeout: 30_000 }
  );
});

// The to-do card reads its own width: the action under the text on a phone, the sub-line on the
// title's line from 64 rem, the reason left of Run.
const stepsOf = (page: Page) => card(page).getByRole('list', { name: 'Steps' });

test.describe('the to-do card at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('c330: each action is under its text, the done line gives its facts the whole column', async ({
    page,
  }) => {
    await page.goto('/hosts/c330');
    await expect(card(page)).toBeVisible();
    const rows = stepsOf(page).getByRole('listitem');
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i);
      const [title, button] = await boxes(
        page,
        row.locator('bdi').first(),
        row.getByRole('button').first()
      );
      expect(button.y, `row ${i}: the button under the title`).toBeGreaterThanOrEqual(
        title.y + title.height - 1
      );
    }
    const [list, facts, optional] = await boxes(
      page,
      stepsOf(page),
      cardDone(page),
      card(page).getByText('optional', { exact: true })
    );
    expect(optional.y, 'optional under the facts').toBeGreaterThanOrEqual(
      facts.y + facts.height - 1
    );
    expect(facts.width).toBeGreaterThanOrEqual(list.width * 0.7);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
    ).toBe(true);
  });
});

test.describe('the to-do card at 2560 px', () => {
  test.use({ viewport: { width: 2560, height: 1440 } });

  test('c017: the reason is left of Run, on the title line of the card', async ({ page }) => {
    await page.goto('/hosts/c017');
    const [title, reason, run] = await boxes(
      page,
      card(page).getByRole('heading', { name: 'Back to production' }),
      card(page).getByText('Write down what was done first (step 2).'),
      card(page).getByRole('button', { name: 'Run the remaining steps' })
    );
    expect(title.x + title.width).toBeLessThanOrEqual(reason.x);
    expect(reason.x + reason.width, 'the reason ends left of Run').toBeLessThanOrEqual(run.x + 1);
    expect(
      Math.abs(reason.y + reason.height / 2 - (run.y + run.height / 2)),
      'on one row'
    ).toBeLessThanOrEqual(4);
    expect(run.y).toBeLessThan(title.y + title.height);
  });
});

test.describe('the to-do card at 1920 px', () => {
  test.use({ viewport: { width: 1920, height: 1080 } });

  test('c017: Run is under the steps, and nothing runs under the title', async ({ page }) => {
    await page.goto('/hosts/c017');
    const run = card(page).getByRole('button', { name: 'Run the remaining steps' });
    const [last, button] = await boxes(page, stepsOf(page).getByRole('listitem').last(), run);
    expect(button.y).toBeGreaterThanOrEqual(bottom(last) - 1);
    // The blocked steps keep their buttons, disabled.
    await expect(card(page).getByRole('button', { name: /^Acknowledge error/ })).toBeDisabled();
    await expect(card(page).getByRole('button', { name: /^Resume/ })).toBeDisabled();
  });
});

test.describe('the to-do card at 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 1000 } });

  test('c017: a card under 64 rem keeps each sub-line under its title', async ({ page }) => {
    await page.goto('/hosts/c017');
    await expect(card(page)).toBeVisible();
    expect((await box(card(page))).width / 16, 'a card narrower than 64 rem').toBeLessThan(64);
    const rows = stepsOf(page).getByRole('listitem');
    const n = await rows.count();
    for (let i = 0; i < n; i++) {
      const row = rows.nth(i);
      const [title, line] = await boxes(
        page,
        row.locator('bdi').first(),
        row.locator('span[id]').first()
      );
      expect(line.y, `row ${i}`).toBeGreaterThanOrEqual(title.y + title.height - 1);
    }
  });
});

// The first baseline of the source label of a Journal line, and of its text, read in one frame: a
// zero-size inline-block sits on the baseline, and its top is the line.
const baselines = (line: Locator) =>
  line.evaluate((el) =>
    [':scope > span', 'p'].map((selector) => {
      const probe = document.createElement('span');
      probe.style.display = 'inline-block';
      probe.style.width = '0';
      probe.style.height = '0';
      el.querySelector(selector)!.prepend(probe);
      const top = probe.getBoundingClientRect().top;
      probe.remove();
      return top;
    })
  );

test.describe('the Journal line at 1920 px', () => {
  test.use({ viewport: { width: 1920, height: 1000 } });

  for (const path of ['/hosts/c017', '/hosts/c017/journal']) {
    test(`${path}: the source label sits on the text's baseline`, async ({ page }) => {
      await page.goto(path);
      const line = page
        .getByRole('list', { name: 'Journal of c017' })
        .getByRole('listitem')
        .first();
      await expect(line).toBeVisible();
      const [label, text] = await baselines(line);
      expect(Math.abs(label - text), 'label vs text baseline').toBeLessThanOrEqual(1);
    });
  }
});

for (const theme of ['deep-blue', 'light']) {
  test(`a probe that Prometheus did not answer reads "Not checked", in the ${theme} theme`, async ({
    page,
  }) => {
    // axe would read the contrast of a toast that starts to fade during its scan.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript((theme) => {
      localStorage.setItem('bbui.appearance', JSON.stringify({ theme }));
    }, theme);
    await page.goto('/hosts/g001?director=1');
    await expect(page.locator('html.deep-blue')).toHaveCount(theme === 'deep-blue' ? 1 : 0);
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Stop Prometheus' }).click();
    await expect(director.getByRole('button', { name: 'Start Prometheus' })).toBeVisible();
    await director.getByRole('button', { name: 'Close' }).click();

    await header(page, 'g001').getByRole('button', { name: 'Probe now' }).click();
    await expect(tileOf(page, 'Supervision')).toContainText('10 of 11 passed, 1 not checked');

    await tab(page, 'Probes').click();
    const row = page
      .getByRole('region', { name: 'Probes', exact: true })
      .getByRole('listitem')
      .filter({ hasText: 'Node temperature' });
    await expect(row.getByText('Not checked', { exact: true })).toBeVisible();
    await expect(row).toContainText('Prometheus did not answer (http://mg1:9090');
    await expect(row).toContainText(/\. Passed when last checked, .*\d\d:\d\d/);
    expect(await axeViolations(page)).toEqual([]);

    // The query is one long word to a browser: it wraps, here and in "Where the probes come from".
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByText('Where the probes come from')).toBeVisible();
    expect(await scrollWidths(page, 390)).toEqual([]);

    // On its group too, counted. A link of the page: a new load would start another world.
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.getByRole('navigation').getByRole('link', { name: 'Hosts', exact: true }).click();
    await page.getByRole('tab', { name: /^Groups/ }).click();
    const countIn = (role: 'table' | 'list') =>
      page.getByRole(role, { name: 'Groups' }).getByText(/^Not checked on \d+ hosts?$/);
    await expect(countIn('table')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(countIn('list')).toBeVisible();
    expect(await scrollWidths(page, 390)).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
  });
}
