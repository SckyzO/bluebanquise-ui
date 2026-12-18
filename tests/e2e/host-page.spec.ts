import { expect, test, type Locator, type Page } from '@playwright/test';

// The new host page at /hosts/:name. What the unit tests cannot say: a reload, real widths, and
// where the focus lands in a real browser.

const tab = (page: Page, name: string) => page.getByRole('tab', { name: new RegExp(`^${name}`) });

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
  await expect(line).toContainText('part PSU · ticket RMA-1');
  await expect(field).toHaveValue('');
});

test('?tab=events opens the Journal', async ({ page }) => {
  await page.goto('/hosts/c001?tab=events');
  await expect(tab(page, 'Journal')).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('region', { name: 'Actions', exact: true })).toBeVisible();
});

test(`on c017, take over mlefevre's claim (it asks first), then "I'm done", then "I'm on it"`, async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  // The seeded claim is 20 minutes old: just after midnight, its time carries the day.
  await expect(
    page.getByText(/^mlefevre is on it since (\d+ [A-Z][a-z]{2} )?\d\d:\d\d/)
  ).toBeVisible();

  await page.getByRole('button', { name: 'Take over', exact: true }).click();
  const ask = page.getByRole('alertdialog');
  await expect(ask).toContainText(
    /mlefevre is on c017 since (\d+ [A-Z][a-z]{2} )?\d\d:\d\d\. Take over\?/
  );
  await ask.getByRole('button', { name: 'Take over', exact: true }).click();
  await expect(ask).toBeHidden();
  await expect(page.getByText(/^You are on it since \d\d:\d\d/)).toBeVisible();
  // The line's one button, now "I'm done", has the focus back from the confirmation.
  const done = page.getByRole('button', { name: "I'm done", exact: true });
  await expect(done).toBeFocused();

  await done.click();
  await expect(page.getByText(/is on it since|are on it since/)).toHaveCount(0);
  const onIt = page.getByRole('button', { name: "I'm on it", exact: true });
  await expect(onIt).toBeFocused();
  await onIt.click();
  await expect(page.getByText(/^You are on it since \d\d:\d\d/)).toBeVisible();
  await expect(done).toBeFocused();
});

test('?tab=probes survives a reload; All 9 moves the focus to the Probes tab', async ({ page }) => {
  await page.goto('/hosts/c017?tab=probes');
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');
  await page.reload();
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');

  await page.goto('/hosts/c017');
  await expect(tab(page, 'Overview')).toHaveAttribute('aria-selected', 'true');
  await page.getByRole('link', { name: 'All 9' }).click();
  await expect(page).toHaveURL(/tab=probes/);
  await expect(tab(page, 'Probes')).toHaveAttribute('aria-selected', 'true');
  await expect(tab(page, 'Probes')).toBeFocused();
});

test.describe('at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('every tab has no horizontal scroll, and the verdict and the header buttons are visible', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
    // The verdict and Open in are in the page, and below 56 rem the divider between the name and
    // the verdict is not drawn.
    await expect(page.getByText('Out of production: 2 to fix')).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole('button', { name: 'Open in Loki' })).toBeInViewport({ ratio: 1 });
    await expect(
      page.getByRole('heading', { name: 'c017', level: 1 }).locator('xpath=..').locator('.w-px')
    ).toBeHidden();
    const tabs = [
      'Overview',
      'Probes',
      'Metrics',
      'Jobs',
      'Journal',
      'Logs',
      'Console',
      'Inventory',
    ];
    for (const name of tabs) {
      await tab(page, name).click();
      await expect(tab(page, name)).toHaveAttribute('aria-selected', 'true');
      // The page itself never scrolls sideways: the tab strip scrolls inside its own box.
      const wide = await page.evaluate(() => {
        const out: string[] = [];
        if (document.documentElement.scrollWidth > window.innerWidth) out.push('html');
        for (let el = document.querySelector('main'); el; el = el.parentElement) {
          if (el.scrollWidth > window.innerWidth) out.push(el.tagName.toLowerCase());
        }
        return out;
      });
      expect(wide, `${name}: elements wider than the screen`).toEqual([]);
      // The header is above the tabs: a click on a tab may have scrolled it out of sight.
      await page
        .getByRole('heading', { name: 'c017', level: 1 })
        .evaluate((h) => h.scrollIntoView());
      for (const button of ['Probe now', 'Power', 'Actions']) {
        // The header's, first on the page: on the Overview, the Back to production card has its
        // own Probe now.
        await expect(
          page.getByRole('button', { name: new RegExp(`^${button}`) }).first(),
          `${name}: ${button}`
        ).toBeInViewport({ ratio: 1 });
      }
    }
  });
});

/**
 * The header's columns: the tile in a column of its own, before the name; the breadcrumb, the
 * name, the why line and the meta all start at the name's x; Open in ends where the controls do.
 */
async function expectColumns(page: Page) {
  const box = async (l: Locator) => (await l.boundingBox())!;
  const name = await box(page.getByRole('heading', { name: 'c017', level: 1 }));
  const tile = await box(page.getByTestId('verdict-tile'));
  const crumb = await box(
    page.getByRole('navigation', { name: 'Breadcrumb' }).getByRole('link', { name: 'Hosts' })
  );
  const why = await box(
    page.getByText(/^Kernel errors \(dmesg\) failed .*; drained by supervision$/)
  );
  const meta = await box(page.getByText(/^fn_compute · .* · rack r01 · /));
  expect(tile.x + tile.width, 'the tile before the name').toBeLessThan(name.x);
  expect(Math.abs(crumb.x - name.x), 'the breadcrumb at the name').toBeLessThan(2);
  expect(Math.abs(why.x - name.x), 'the why at the name').toBeLessThan(2);
  expect(Math.abs(meta.x - name.x), 'the meta at the name').toBeLessThan(2);
  const openIn = await box(page.getByRole('button', { name: 'Open in Alertmanager' }));
  const actions = await box(page.getByRole('button', { name: /^Actions/ }).first());
  expect(
    Math.abs(openIn.x + openIn.width - (actions.x + actions.width)),
    'Open in at the far right, under the actions'
  ).toBeLessThan(2);
}

// The approved mockup's width: the verdict on the name's line, the claim line on the next one (the
// row wraps), then the why line, and the meta with Open in at its end.
test.describe('at 1340 px', () => {
  test.use({ viewport: { width: 1340, height: 1000 } });

  test("the header has the mockup's rows: the name and its verdict, the claim, why, the meta", async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const h1 = page.getByRole('heading', { name: 'c017', level: 1 });
    await expect(h1).toBeVisible();
    const claim = page.getByRole('button', { name: /^(I'm on it|I'm done|Take over)$/ });
    await expect(claim).toBeVisible();
    const box = async (l: Locator) => (await l.boundingBox())!;
    const middle = (b: { y: number; height: number }) => b.y + b.height / 2;

    const name = await box(h1);
    const verdict = await box(page.getByText('Out of production: 2 to fix', { exact: true }));
    expect(Math.abs(middle(verdict) - middle(name)), 'the verdict on the name line').toBeLessThan(
      4
    );

    const holder = await box(page.getByText(/ on it since /).first());
    const button = await box(claim);
    expect(Math.abs(middle(button) - middle(holder)), 'the claim line on one line').toBeLessThan(4);

    const why = await box(
      page.getByText(/^Kernel errors \(dmesg\) failed .*; drained by supervision$/)
    );
    expect(holder.y, 'the claim line before the why').toBeLessThan(why.y);
    expect(why.y, 'the why under the name').toBeGreaterThanOrEqual(name.y + name.height - 1);

    const meta = await box(page.getByText(/^fn_compute · .* · rack r01 · /));
    expect(meta.height, 'the meta on one line').toBeLessThan(24);
    expect(meta.y, 'the meta under the why').toBeGreaterThanOrEqual(why.y + why.height - 1);

    const openIn = await box(page.getByRole('button', { name: 'Open in Alertmanager' }));
    expect(Math.abs(middle(openIn) - middle(meta)), 'Open in on the meta line').toBeLessThan(12);
    expect(openIn.x, 'Open in at the end of the row').toBeGreaterThan(meta.x + meta.width);

    const probe = await box(page.getByRole('button', { name: /^(Probe now|Probing…)$/ }).first());
    expect(probe.y, 'the controls on the first line').toBeLessThan(name.y);
    expect(probe.x, 'the controls at its end').toBeGreaterThan(verdict.x + verdict.width);
    await expectColumns(page);
  });
});

// A wide page, where the header holds the name, the verdict and the claim line on one row, the why
// line under it, then the meta with Open in at its end, and the controls at the end of the first
// line, with the tile in a column of its own. The verdict stays on the name's line at 1340 px too;
// only 1920 px pins the claim line there.
test.describe('at 1920 px', () => {
  test.use({ viewport: { width: 1920, height: 1000 } });

  test("the header has the mockup's rows: the name and its verdict, why, the meta", async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const h1 = page.getByRole('heading', { name: 'c017', level: 1 });
    await expect(h1).toBeVisible();
    const claim = page.getByRole('button', { name: /^(I'm on it|I'm done|Take over)$/ });
    await expect(claim).toBeVisible();
    const box = async (l: Locator) => (await l.boundingBox())!;
    const middle = (b: { y: number; height: number }) => b.y + b.height / 2;

    const name = await box(h1);
    const verdict = await box(page.getByText('Out of production: 2 to fix', { exact: true }));
    expect(Math.abs(middle(verdict) - middle(name)), 'the verdict on the name line').toBeLessThan(
      4
    );

    const holder = await box(page.getByText(/ on it since /).first());
    const button = await box(claim);
    expect(Math.abs(middle(button) - middle(holder)), 'the claim line on one line').toBeLessThan(4);
    expect(Math.abs(middle(button) - middle(name)), 'the claim on the name line').toBeLessThan(4);

    const why = await box(
      page.getByText(/^Kernel errors \(dmesg\) failed .*; drained by supervision$/)
    );
    expect(why.y, 'the why under the name').toBeGreaterThanOrEqual(name.y + name.height - 1);

    const meta = await box(page.getByText(/^fn_compute · .* · rack r01 · /));
    expect(meta.height, 'the meta on one line').toBeLessThan(24);
    expect(meta.y, 'the meta under the why').toBeGreaterThanOrEqual(why.y + why.height - 1);

    const openIn = await box(page.getByRole('button', { name: 'Open in Grafana' }));
    expect(Math.abs(middle(openIn) - middle(meta)), 'Open in on the meta line').toBeLessThan(12);
    expect(openIn.x, 'Open in at its end').toBeGreaterThan(meta.x + meta.width);

    const probe = await box(page.getByRole('button', { name: /^(Probe now|Probing…)$/ }).first());
    expect(probe.y, 'the controls on the first line').toBeLessThan(name.y + name.height);
    expect(probe.x, 'the controls at its end').toBeGreaterThan(verdict.x + verdict.width);
    await expectColumns(page);
  });
});

// The band's rows, as boxes: the chip, the title and reason, the action.
async function bandRows(page: Page) {
  const band = page.getByRole('region', { name: 'Needs attention' });
  await expect(band.getByRole('listitem').first()).toBeVisible();
  return band.getByRole('listitem').evaluateAll((items) =>
    items.map((li) => {
      const [chip, what, action] = [...li.children].map((el) => el.getBoundingClientRect());
      const row = li.getBoundingClientRect();
      // A row with nothing to do here (no fresh data, BMC error) has no action.
      const button = li.querySelector('button')?.getBoundingClientRect() ?? null;
      return { row, chip: chip!, what: what!, action: action ?? null, button };
    })
  );
}

test.describe('the band at 390 px', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('each row stacks its chip, its title and reason, then its action at full width (spec section 12)', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const rows = await bandRows(page);
    expect(rows.length).toBeGreaterThan(1);
    for (const { row, chip, what, button } of rows) {
      expect(chip.bottom).toBeLessThanOrEqual(what.top + 1);
      if (button === null) continue;
      expect(what.bottom).toBeLessThanOrEqual(button.top + 1);
      // The row's width, its padding aside.
      expect(button.width).toBeGreaterThan(row.width - 40);
    }
  });
});

test.describe('the band at 1340 px', () => {
  test.use({ viewport: { width: 1340, height: 1000 } });

  test('its chips make one column, the text and the actions beside them on one line', async ({
    page,
  }) => {
    await page.goto('/hosts/c017');
    const rows = await bandRows(page);
    expect(rows.length).toBeGreaterThan(1);
    const [first] = rows;
    for (const { chip, what, action } of rows) {
      expect(Math.round(chip.left)).toBe(Math.round(first!.chip.left));
      expect(Math.round(chip.width)).toBe(Math.round(first!.chip.width));
      expect(Math.round(what.left)).toBe(Math.round(first!.what.left));
      expect(what.left).toBeGreaterThanOrEqual(chip.right);
      if (action !== null) expect(action.left).toBeGreaterThanOrEqual(what.right);
    }
  });
});

for (const width of [1280, 1440]) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height: 1000 } });

    test(`two columns, no card over another, nothing clipped, right cards at least 18rem`, async ({
      page,
    }) => {
      await page.goto('/hosts/c017');
      const overview = page.getByRole('tabpanel');
      // The system tiles are a full-width row above the two columns, not a card of either.
      const cards = overview.locator(
        'xpath=.//*[contains(concat(" ", @class, " "), " rounded-2xl ")][not(ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")])][not(ancestor::section[@aria-labelledby="system-tiles-title"])]'
      );
      await expect(cards.first()).toBeVisible();
      const n = await cards.count();
      expect(n).toBeGreaterThan(6);
      const boxes = [];
      for (let i = 0; i < n; i++) {
        const b = await cards.nth(i).boundingBox();
        expect(b, `card ${i}`).not.toBeNull();
        boxes.push(b!);
      }
      // Two columns: the cards start at two distinct left edges.
      const lefts = [...new Set(boxes.map((b) => Math.round(b.x)))];
      expect(lefts.length, `left edges ${lefts.join(', ')}`).toBeGreaterThanOrEqual(2);
      // No card over another.
      for (const [i, a] of boxes.entries()) {
        for (const [j, b] of boxes.slice(i + 1).entries()) {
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
      const right = boxes.filter((b) => Math.round(b.x) === rightEdge);
      expect(right.length).toBeGreaterThan(1);
      for (const b of right) expect(b.width).toBeGreaterThanOrEqual(288);
      // Nothing clipped: no card reaches past the screen, and none holds a child wider than itself.
      for (const b of boxes) expect(b.x + b.width).toBeLessThanOrEqual(width + 0.5);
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
      const box = await tiles.boundingBox();
      expect(box!.x + box!.width).toBeLessThanOrEqual(width + 0.5);
      // The grid sets the rows: four in one from 1440 px, two by two at 1280 px, whose content is
      // under the grid's 60 rem step. Either way the tiles end above the first column's first card.
      const tops = await Promise.all(
        ['Supervision', 'Slurm', 'Power', 'Alerts'].map(async (name) => {
          // The group is `display: contents`, with no box: its card is the tile.
          const tile = await tiles
            .getByRole('group', { name })
            .locator('xpath=./*')
            .first()
            .boundingBox();
          return tile!.y;
        })
      );
      expect(new Set(tops).size).toBe(width >= 1440 ? 1 : 2);
      const firstCard = await page
        .getByRole('tabpanel')
        .locator(
          'xpath=.//*[contains(concat(" ", @class, " "), " rounded-2xl ")][not(ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")])][not(ancestor::section[@aria-labelledby="system-tiles-title"])]'
        )
        .first()
        .boundingBox();
      expect(box!.y + box!.height).toBeLessThanOrEqual(firstCard!.y + 0.5);
      // The visually hidden h2 is a 1 px box by design: it is not what clips.
      const clipped = await tiles.evaluate((el) =>
        [...el.querySelectorAll('*:not(.sr-only)')]
          .filter((c) => c.scrollWidth > c.clientWidth + 1)
          .map((c) => c.tagName)
      );
      expect(clipped).toEqual([]);
    });
  });
}

test("the band's Acknowledge error on c017 moves the focus to the next row's action; on a host with one row, to the h1", async ({
  page,
}) => {
  // Resume waits for Slurm to show the node back, which takes up to one refresh (30 s).
  test.setTimeout(60_000);
  const band = page.getByRole('region', { name: 'Needs attention' });
  // A row's action, by the row it acts on: the band sits behind the open dialog, where a role
  // query does not reach.
  const rowAction = (row: string) => page.locator(`[data-row-action="${row}"]`);

  // c017: the error, the drain and an alert. The row after the error is the drain's Resume.
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  await band.getByRole('button', { name: 'Acknowledge error…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Reason/).fill('fixed');
  await dialog.getByRole('button', { name: 'Acknowledge error on c017', exact: true }).click();
  // The dialog shows the result: once the row is gone, Close gives the focus to the next row's.
  await expect(rowAction('latched')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(band.getByRole('button', { name: 'Resume…' })).toBeFocused();

  // c098 has one row, the drain: Resume asks its reason, prefilled with the row's title. The
  // result is closed at once, most often before Slurm shows the node back (Resume… then has the
  // focus again). Once the row is gone there is no action left, and the focus goes to the h1.
  await page.goto('/hosts/c098');
  await expect(band.getByRole('listitem')).toHaveCount(1);
  await band.getByRole('button', { name: 'Resume…' }).click();
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue(/^Slurm: drained by mlefevre, $/);
  await dialog.getByRole('button', { name: 'Resume c098', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(band).toHaveCount(0, { timeout: 40_000 });
  await expect(page.getByRole('heading', { name: 'c098', level: 1 })).toBeFocused();
});

// Back to production and Take out of production. The card's list and the Director's list are both
// named "Steps": the card is scoped by its heading.
const card = (page: Page) => page.getByRole('region', { name: 'Back to production', exact: true });
const cardSteps = (page: Page) => card(page).getByRole('list', { name: 'Steps' });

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

test('c211 back to production: a note, then the remaining steps, followed from the Logs tab', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/hosts/c211');
  await expect(page.getByRole('heading', { name: 'c211', level: 1 })).toBeVisible();
  // The seeded logbook entry already ticks step 1. The test still writes its note, the newer
  // record, which the run's reason then takes.
  const record = cardSteps(page).getByRole('listitem').first();
  await expect(record).toContainText('by jdoe: DIMM B2 replaced logbook entry');
  await writeNote(page, 'replaced the DIMM, memtest clean', 'menu');
  await expect(record).toContainText('by jdoe: replaced the DIMM, memtest clean note');

  await card(page).getByRole('button', { name: 'Run the remaining steps' }).click();
  const dialog = page.getByRole('dialog');
  // The reason is prefilled from step 1's record.
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue('replaced the DIMM, memtest clean');
  await dialog.getByRole('button', { name: /^Run \d+ steps?$/ }).click();
  await expect(dialog).toBeHidden();

  // The band's line follows the run from any tab.
  await tab(page, 'Logs').click();
  await expect(tab(page, 'Logs')).toHaveAttribute('aria-selected', 'true');
  const band = page.getByRole('region', { name: 'Needs attention' });
  // The run may already be over: its last line stays in the band's status until the state moves.
  await expect(band.getByRole('status')).toContainText(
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

test('c017: Run is disabled until a note is written, step 1 then shows "by jdoe", and the run stops at step 2 naming Kernel errors (dmesg)', async ({
  page,
}) => {
  await page.goto('/hosts/c017');
  await expect(page.getByRole('heading', { name: 'c017', level: 1 })).toBeVisible();
  const run = card(page).getByRole('button', { name: 'Run the remaining steps' });
  await expect(run).toBeDisabled();
  await expect(card(page)).toContainText('Write down what was done first (step 1).');

  await writeNote(page, 'cleaned the fan filter');
  await expect(cardSteps(page).getByRole('listitem').first()).toContainText('by jdoe');
  await expect(run).toBeEnabled();

  await run.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel(/^Reason/)).toHaveValue('cleaned the fan filter');
  await dialog.getByRole('button', { name: /^Run \d+ steps?$/ }).click();
  await expect(dialog).toBeHidden();

  // Probe now finds the kernel errors still there: the run stops and says which check.
  const band = page.getByRole('region', { name: 'Needs attention' });
  await expect(band.getByRole('status')).toContainText('Kernel errors (dmesg) still fails', {
    timeout: 20_000,
  });
  await expect(band.getByRole('button', { name: 'Stop' })).toHaveCount(0);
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
  await expect(card(page)).toContainText('In maintenance since');
  await expect(page.getByText(/^Out of production/).first()).toBeVisible();
  await expect(card(page)).toContainText('Drained in Slurm', { timeout: 40_000 });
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

test('Stop from the band: start on c211, open Journal, press Stop, then read the last step', async ({
  page,
}) => {
  test.setTimeout(60_000);
  await page.goto('/hosts/c211');
  await expect(page.getByRole('heading', { name: 'c211', level: 1 })).toBeVisible();
  // The seeded logbook entry ticks step 1. A newer note asks for a new pass, so the run starts
  // with Probe now and is still going when Stop lands.
  await writeNote(page, 'replaced the DIMM', 'menu');
  await card(page).getByRole('button', { name: 'Run the remaining steps' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /^Run \d+ steps?$/ })
    .click();

  await tab(page, 'Journal').click();
  const band = page.getByRole('region', { name: 'Needs attention' });
  await band.getByRole('button', { name: 'Stop' }).click();
  // The step in flight when Stop lands is a probe, an end of maintenance or a resume.
  await expect(band.getByRole('status')).toHaveText(
    /^Stopped by you after (Probe now|End maintenance|Resume)\.$/,
    { timeout: 30_000 }
  );
});
