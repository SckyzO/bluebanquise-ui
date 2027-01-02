import { expect, test, type Page } from '@playwright/test';
import { boxes, newsCounter, openNews, scrollWidths, switchRole } from './helpers';

/** The counter of the stage `label`, above Now's table. */
const stageButton = (page: Page, label: string) =>
  page
    .getByRole('group', { name: 'Stages' })
    .getByRole('button', { name: new RegExp(`^${label}`) });

test('the journal finds a logbook entry, the Notes chip filters it out, and a viewer sees the lock', async ({
  page,
}) => {
  await page.goto('/operations?tab=journal');
  const journal = page.getByRole('table', { name: 'Journal' });

  await page.getByRole('textbox', { name: 'Search the journal' }).fill('NVMe');
  const entry = journal.getByRole('row').filter({ hasText: 'NVMe swapped' });
  await expect(entry).toHaveCount(1);
  await expect(entry).toContainText('c145');
  await expect(entry).toContainText('RMA 87120');

  // The entry is a logbook one, so the Notes chip leaves it out.
  await page.getByRole('radio', { name: 'Notes' }).click();
  await expect(page).toHaveURL(/kind=notes/);
  // The search still says NVMe, so the table is empty once loaded: wait for that, as placeholder
  // rows hold the body while it loads.
  await expect(page.getByText('Nothing in the journal for these filters.')).toBeVisible();
  await expect(page.getByText('NVMe swapped')).toHaveCount(0);

  // The chip back on Logbook brings it back.
  await page.getByRole('radio', { name: 'Logbook' }).click();
  await expect(journal.getByRole('row').filter({ hasText: 'NVMe swapped' })).toHaveCount(1);

  await switchRole(page, 'Viewer');
  await expect(page.getByText('The journal is locked')).toBeVisible();
  await expect(page.getByText('NVMe swapped')).toHaveCount(0);
});

// Now on the seeded world. A load builds the world again, so each test starts
// from it; Back today is left aside, as it depends on the time of day.
test.describe('the Now tab', () => {
  const COLUMNS = ['Stage', 'Nodes', 'Age', 'What', 'Who', 'Last update', 'Action'];

  // The table, not the cards DataTable draws for a phone.
  const table = (page: Page) => page.getByRole('table', { name: 'Items' });
  /** The row of a node set, as the Nodes column writes it. */
  const rowOf = (page: Page, nodes: string) =>
    table(page)
      .getByRole('row')
      .filter({ has: page.getByText(nodes, { exact: true }) });
  const cellOf = (page: Page, nodes: string, column: string) =>
    rowOf(page, nodes).getByRole('cell').nth(COLUMNS.indexOf(column));
  /** Each row as "Stage nodes", in order, Back today's left out. */
  const rows = (page: Page) =>
    table(page)
      .locator('tbody tr')
      .evaluateAll((trs) =>
        trs
          .map((tr) => {
            const [stage, nodes] = [...tr.querySelectorAll('td')].map((td) => td.innerText);
            // Under a stage, the hidden "yours". A set and its count are two boxes of one line.
            return `${stage!.split('\n')[0]} ${nodes!.replace('\n', ' ')}`;
          })
          .filter((row) => !row.startsWith('Back '))
      );

  test('the sidebar opens it on Now, with the seeded counters and rows', async ({ page }) => {
    await page.goto('/');
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Operations', exact: true })
      .click();
    await expect(page).toHaveURL(/\/operations$/);
    await expect(page.getByRole('tab', { name: /^Now/ })).toHaveAttribute('aria-selected', 'true');

    for (const [label, count, line] of [
      ['Detected', 5, '5 nodes, oldest 3 h (svc4)'],
      ['Assigned', 3, '1 without news for 2 h'],
      ['In maintenance', 2, '3 nodes, 2 ready to finish'],
    ] as const) {
      await expect(stageButton(page, label)).toHaveText(`${label} ${count} ${line}`, {
        useInnerText: true,
      });
    }
    await expect(stageButton(page, 'Back today')).toBeVisible();

    await expect
      .poll(() => rows(page))
      .toEqual([
        'Detected c330',
        'Detected io07',
        'Detected c145',
        'Detected svc4',
        'Detected login3',
        'Assigned c017',
        'Assigned io11',
        'Assigned c098',
        'Maintenance g013',
        'Maintenance c[211-212] (2)',
      ]);
    // On one line of the screen too.
    const tops = await cellOf(page, 'c[211-212]', 'Nodes')
      .locator('a, a + span')
      .evaluateAll((boxes) => boxes.map((box) => box.getBoundingClientRect().top));
    expect(tops).toHaveLength(2);
    expect(tops[0]).toBe(tops[1]);
    for (const [nodes, title] of [
      ['c330', 'BMC answers (bmc)'],
      ['io07', 'Disk health (SMART) (disk_smart)'],
      ['c145', 'Services running (services)'],
      ['svc4', 'NodeClockSkew'],
      ['login3', 'NodeHighLoad'],
      ['c017', 'Kernel errors (dmesg)'],
      ['io11', 'LustreOSTSpaceLow'],
      ['c098', 'Slurm: drained, IB link flapping, investigating'],
      ['g013', 'GPU firmware update'],
      ['c[211-212]', 'DIMM B2 swap'],
    ]) {
      await expect(cellOf(page, nodes, 'What')).toContainText(title);
    }
  });

  test('a name beside its portrait is level with the rest of its row', async ({ page }) => {
    await page.goto('/operations');
    const row = page.getByRole('row').filter({ hasText: 'c098' });
    const name = row.getByText('alice', { exact: true });
    await expect(name).toBeVisible();
    await expect(row.locator('img')).toBeVisible();
    const [who, update] = await boxes(page, name, row.getByText(/^No update for/));
    const middle = ({ y, height }: { y: number; height: number }) => y + height / 2;
    expect(Math.abs(middle(who) - middle(update))).toBeLessThanOrEqual(1.5);
  });

  test('Mine shows io11 and c[211-212]; c098 reads "No update for 2 h 40"', async ({ page }) => {
    await page.goto('/operations');
    // alice took it 2 h 40 ago and wrote nothing since.
    await expect(cellOf(page, 'c098', 'Last update')).toHaveText('No update for 2 h 40');

    await page.getByRole('radio', { name: /^Mine/ }).click();
    await expect(page).toHaveURL(/[?&]who=mine/);
    await expect.poll(() => rows(page)).toEqual(['Assigned io11', 'Maintenance c[211-212] (2)']);
  });

  test('Assign to me on c145 moves it to Assigned with "you", until a reload', async ({ page }) => {
    await page.goto('/operations');
    await expect(
      cellOf(page, 'c145', 'Stage').getByText('Detected', { exact: true })
    ).toBeVisible();

    await rowOf(page, 'c145').getByRole('button', { name: 'Assign to me c145' }).click();
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'c145 is assigned to you' })
    ).toBeVisible();
    await expect(
      cellOf(page, 'c145', 'Stage').getByText('Assigned', { exact: true })
    ).toBeVisible();
    await expect(cellOf(page, 'c145', 'Who').getByText('you', { exact: true })).toBeVisible();

    // The claim lives in the simulated store, which a load builds again.
    await page.reload();
    await expect(
      cellOf(page, 'c145', 'Stage').getByText('Detected', { exact: true })
    ).toBeVisible();
    await expect(cellOf(page, 'c145', 'Who')).toHaveText('unassigned');
    await expect(
      rowOf(page, 'c145').getByRole('button', { name: 'Assign to me c145' })
    ).toBeEnabled();
  });

  test("the rack scenario's first step gives one row, Rack r05 is down, on 32 nodes", async ({
    page,
  }) => {
    await page.goto('/operations?director=1');
    await expect(rowOf(page, 'c145')).toBeVisible();
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
    // The steps open their own views: stay on Now. Follow is on with every new world.
    const follow = director.getByRole('switch', { name: /^Follow/ });
    if (await follow.isChecked()) await follow.click();
    await expect(follow).not.toBeChecked();
    const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await director.getByRole('button', { name: 'Start' }).click();
    await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');

    // Step 1 takes the 32 nodes down 90 ms apart, on the world clock. Next step runs what is left of
    // it at once, as the Director does before any step, and step 2 only opens the Alerts page: once
    // step 2 is current, the rack is down in the world, and the default timeout is the page's own.
    await director.getByRole('button', { name: 'Next step' }).click();
    await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
    const storm = table(page).getByRole('row').filter({ hasText: 'Rack r05 is down' });
    await expect(storm).toHaveCount(1);
    await expect(storm.getByRole('cell').nth(COLUMNS.indexOf('Nodes'))).toHaveText(
      'c[129-160] (32, r05)'
    );
    // Narrower, Nodes puts the count under the set, and cuts neither.
    await page.setViewportSize({ width: 1600, height: 900 });
    // The title is on one line from 1600 px: the page has drawn that width.
    await expect(
      storm.getByRole('cell').nth(COLUMNS.indexOf('What')).locator('.truncate')
    ).toHaveCount(1);
    await expect
      .poll(() =>
        storm
          .getByRole('cell')
          .nth(COLUMNS.indexOf('Nodes'))
          .locator('.truncate')
          .evaluateAll((texts) => texts.map((t) => t.scrollWidth > t.clientWidth))
      )
      .toEqual([false, false]);
    // Without power the rack fails its SSH gate first: a window of 1920 px has room for it on the
    // row. c145 was in error already: its failed checks join the rack's item, and it has no row of
    // its own.
    await page.setViewportSize({ width: 1920, height: 1080 });
    await expect(storm).toContainText('SSH reachable (32)');
    await expect(rowOf(page, 'c145')).toHaveCount(0);
  });

  test('a whole rack and two nodes elsewhere, drained together, are two rows for two people', async ({
    page,
  }) => {
    await page.goto('/slurm');
    await page.getByLabel('Nodes').fill('c[161-194]');
    await page.getByLabel('Reason').fill('PDU swap');
    await page.getByRole('button', { name: 'Drain', exact: true }).click();
    // Not a load: it would build the world again.
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Operations', exact: true })
      .click();
    // A node every 160 ms: the rack is whole after more than the 5 s of a plain wait.
    await expect(cellOf(page, 'c[161-192]', 'What')).toContainText(
      'Slurm: drained, PDU swap in rack r06',
      { timeout: 20_000 }
    );
    await expect(cellOf(page, 'c[161-192]', 'Nodes')).toHaveText('c[161-192] (32, r06)');
    await expect(cellOf(page, 'c[193-194]', 'What')).toContainText(/Slurm: drained, PDU swap$/);
    await expect(cellOf(page, 'c[193-194]', 'Nodes')).toHaveText('c[193-194] (2)');

    await rowOf(page, 'c[161-192]')
      .getByRole('button', { name: 'Assign to me c[161-192]' })
      .click();
    await expect(cellOf(page, 'c[161-192]', 'Stage')).toContainText('Assigned');
    await expect(cellOf(page, 'c[161-192]', 'Who').getByText('you', { exact: true })).toBeVisible();
    await expect(cellOf(page, 'c[193-194]', 'Stage')).toHaveText('Detected');
    await expect(cellOf(page, 'c[193-194]', 'Who')).toHaveText('unassigned');
  });

  test('a viewer reads who, when and the kind of an update, never a text', async ({ page }) => {
    await page.goto('/operations');
    await expect(rowOf(page, 'io11')).toBeVisible();
    await switchRole(page, 'Viewer');

    // Who, when and the kind of entry: io11's note has a text, which the viewer does not get.
    await expect(cellOf(page, 'io11', 'Last update')).toHaveText('25 min ago: note by jdoe');
    await expect(cellOf(page, 'c017', 'Last update')).toHaveText(
      '20 min ago: Assigned to mlefevre'
    );
    // A step is named by the app, not written by anyone: a viewer reads its name.
    await expect(cellOf(page, 'g013', 'Last update')).toHaveText('step 5 of 6: End maintenance');
    await expect(cellOf(page, 'c098', 'What')).toContainText('Slurm: drained');
    // Not in a cell, a label, an id or a tooltip either.
    const html = await page.locator('body').innerHTML();
    for (const text of ['Purging', 'IB link', 'DIMM', 'GPU firmware', 'Fan replaced']) {
      expect(html, text).not.toContain(text);
    }

    const take = rowOf(page, 'c145').getByRole('button', { name: 'Assign to me c145' });
    await expect(take).toBeDisabled();
    // The tooltip describes the focusable wrapper of the disabled button.
    await expect(take.locator('xpath=..')).toHaveAccessibleDescription('Operator role needed.');

    await page.getByRole('tab', { name: 'Journal' }).click();
    await expect(page.getByText('The journal is locked')).toBeVisible();
  });

  test('at 390 px, Now and the Journal do not scroll sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/operations');
    // The cards DataTable draws for a phone.
    await expect(
      page.getByRole('list', { name: 'Items' }).getByText('BMC answers (bmc)', { exact: true })
    ).toBeVisible();
    expect(await scrollWidths(page, 390)).toEqual([]);

    await page.getByRole('tab', { name: 'Journal' }).click();
    await expect(
      page.getByRole('list', { name: 'Journal' }).getByRole('link').first()
    ).toBeVisible();
    expect(await scrollWidths(page, 390)).toEqual([]);
  });

  test('at 1600 px, a row is one line of about 50 px with room for its title, and its nodes open their own page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1600, height: 900 });
    await page.goto('/operations');
    await expect(cellOf(page, 'c330', 'What')).toContainText('BMC answers (bmc)');
    await expect(cellOf(page, 'c330', 'What')).not.toContainText('Also: ');
    // Only the long reason of c098's drain is cut.
    await expect
      .poll(() =>
        table(page)
          .locator(`tbody td:nth-child(${COLUMNS.indexOf('What') + 1}) .truncate`)
          .evaluateAll((titles) =>
            titles.filter((t) => t.scrollWidth > t.clientWidth).map((t) => t.textContent)
          )
      )
      .toEqual(['Slurm: drained, IB link flapping, investigating']);
    const heights = await table(page)
      .locator('tbody tr')
      .evaluateAll((trs) => trs.map((tr) => tr.getBoundingClientRect().height));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(48);
    expect(Math.max(...heights)).toBeLessThanOrEqual(52);
    await rowOf(page, 'c330').getByRole('link', { name: 'c330' }).click();
    await expect(page).toHaveURL(/\/hosts\/c330$/);
  });

  test('at 1920 px, a row says what else is wrong after its title', async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto('/operations');
    await expect(cellOf(page, 'c330', 'What')).toContainText('Also: ');
  });

  for (const width of [1280, 1440]) {
    test(`at ${width} px with the sidebar open, the table shows its seven columns whole`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/operations');
      // Open: a collapsed sidebar draws no label.
      await expect(
        page
          .getByRole('navigation', { name: 'Main navigation' })
          .getByText('Operations', { exact: true })
      ).toBeVisible();
      await expect(rowOf(page, 'c330')).toBeVisible();
      await expect(table(page).getByRole('columnheader')).toHaveText(COLUMNS);
      // The table's scroll box, the nearest ancestor that scrolls sideways, has nothing to scroll.
      const box = await table(page).evaluate((el) => {
        let b = el.parentElement;
        while (b && !/(auto|scroll)/.test(getComputedStyle(b).overflowX)) b = b.parentElement;
        return b ? { scroll: b.scrollWidth, client: b.clientWidth } : null;
      });
      expect(box).not.toBeNull();
      expect(box!.client).toBeGreaterThan(0);
      expect(box!.scroll).toBeLessThanOrEqual(box!.client);
    });
  }
});

// Planned on the seeded world, its clock set to Friday 11 December 2026 09:00 UTC before the load:
// the world starts then, so its three plans fall on Saturday 12, Sunday 13 and Monday 14, the next
// week. The clock runs on from there. The browser is in UTC, so the local Times zone is UTC too.
test.describe('Planned', () => {
  test.use({ timezoneId: 'UTC' });
  test.beforeEach(async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
  });

  const calendar = (page: Page) => page.getByRole('group', { name: /^Schedule for/ });
  /** A day of the week shown, by its accessible name: "Saturday 12 December 2026". */
  const day = (page: Page, name: RegExp) => calendar(page).getByRole('group', { name });

  test('the three seeded plans sit in their weeks, and an Update planned on c[065-068] from the dialog joins them', async ({
    page,
  }) => {
    await page.goto('/operations?tab=planned');
    await expect(
      day(page, /^Saturday,? 12 December 2026$/).getByRole('button', {
        name: /^rack r02 firmware, 32 nodes, mlefevre/,
      })
    ).toBeVisible();
    await expect(
      day(page, /^Sunday,? 13 December 2026$/).getByRole('button', {
        name: /^Drain c\[353-368\], Storage move/,
      })
    ).toBeVisible();
    await expect(calendar(page).getByRole('button', { name: /Slurm 24\.05\.5/ })).toHaveCount(0);

    await page.getByRole('button', { name: 'Next week' }).click();
    await expect(page).toHaveURL(/[?&]week=2026-12-14/);
    await expect(
      day(page, /^Monday,? 14 December 2026$/).getByRole('button', {
        name: /^Slurm 24\.05\.5 on partition gpu, 32 nodes, jdoe/,
      })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Previous week' }).click();
    await expect(page).not.toHaveURL(/[?&]week=/);

    // The header's button opens the dialog on tomorrow, 08:00 to 12:00.
    await page.getByRole('button', { name: 'Plan a maintenance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
    await dialog.getByLabel('Kind').selectOption('update');
    await dialog.getByLabel('Nodes').fill('c[065-068]');
    // The nodes' line counts them, their Slurm nodes and the jobs running on them now.
    await expect(dialog.getByText(/^4 nodes, 4 Slurm nodes, /)).toBeVisible();
    await dialog.getByLabel(/^Reason/).fill('BIOS 2.4');
    await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Planned: 4 nodes (c[065-068])' })
    ).toBeVisible();

    // On Saturday, beside rack r02 firmware.
    const saturday = day(page, /^Saturday,? 12 December 2026$/);
    await expect(saturday.getByRole('button', { name: /^BIOS 2\.4, 4 nodes, jdoe/ })).toBeVisible();
    await expect(saturday.getByRole('button', { name: /^rack r02 firmware/ })).toBeVisible();
  });

  test('Enter in a time field of a plan settles the time and sends nothing', async ({ page }) => {
    await page.goto('/operations?tab=planned');
    await page.getByRole('button', { name: 'Plan a maintenance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
    await dialog.getByLabel('Nodes').fill('c[065-068]');
    await dialog.getByLabel(/^Reason/).fill('BIOS 2.4');
    await expect(dialog.getByRole('button', { name: 'Plan maintenance' })).toBeEnabled();
    const start = dialog.getByRole('combobox', { name: 'Start time' });
    // No such time: the field goes back to the plan's, which must not leave unseen.
    await start.fill('24:00');
    await start.press('Enter');
    await expect(start).toHaveValue('08:00');
    await expect(dialog).toBeVisible();
    await start.fill('1430');
    await start.press('Enter');
    await expect(start).toHaveValue('14:30');
    await expect(dialog.getByRole('combobox', { name: 'End time' })).toHaveValue('18:30');
    await expect(dialog).toBeVisible();
    // Enter in another field still sends the plan.
    await dialog.getByLabel(/^Reason/).press('Enter');
    await expect(dialog).toHaveCount(0);
  });

  test('the Director plays its planned maintenance: Follow opens each view, and c[065-068] end in Back today', async ({
    page,
  }) => {
    test.setTimeout(60_000);
    // On Operations already: each step is a view of it, which Follow opens all the same.
    await page.goto('/operations?director=1');
    const director = page.getByRole('region', { name: 'Director' });
    const pick = director.getByRole('button', { name: 'Planned maintenance on c[065-068]' });
    await expect(pick).toBeVisible();
    // The three titles wrap in the card, which clips what runs past its edge: the last one ends
    // inside it.
    const [card, button] = await boxes(page, director, pick);
    expect(button.x + button.width).toBeLessThanOrEqual(card.x + card.width);
    await pick.click();
    const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    const next = director.getByRole('button', { name: /^(Start|Next step)$/ });

    await next.click();
    await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
    await expect(page).toHaveURL(/\/operations\?tab=planned$/);
    await expect(
      day(page, /^Friday,? 11 December 2026$/).getByRole('button', {
        name: /^BIOS 2\.19 update, 4 nodes, jdoe/,
      })
    ).toBeVisible();

    // The table, not the cards DataTable draws for a phone.
    const rowOf = (nodes: string) =>
      page
        .getByRole('table', { name: 'Items' })
        .getByRole('row')
        .filter({ has: page.getByText(nodes, { exact: true }) });
    await next.click();
    await expect(page).toHaveURL(/\/operations\?stage=maintenance$/);
    // The plan drained them and started their maintenance, signed with its id.
    await expect(rowOf('c[065-068]')).toContainText(/BIOS 2\.19 update \(plan p-\d+, jdoe\)/);

    await next.click();
    await expect(page).toHaveURL(/\/operations\?tab=journal$/);
    await next.click();
    await expect(page).toHaveURL(/\/operations\?stage=back$/);
    await expect(steps.nth(3)).toHaveAttribute('aria-current', 'step');
    // Every probe passed: the plan brought the four back, on its record. Resumed, they are back
    // once their slurmd has registered, 10 s later.
    await expect(rowOf('c[065-068]')).toBeVisible({ timeout: 20_000 });
  });

  test('the Director leaves a plan that did not start: Start now… asks, then its nodes go in maintenance', async ({
    page,
  }) => {
    await page.goto('/operations?director=1');
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Missed plan' }).click();
    await director.getByRole('button', { name: 'Start', exact: true }).click();
    // Follow opened Planned. The banner is on Now too.
    await expect(page).toHaveURL(/\/operations\?tab=planned$/);
    await director.getByRole('button', { name: 'Close', exact: true }).click();
    const title = page.getByText('rack r02 firmware did not start');
    await expect(title).toBeVisible();
    await page.getByRole('tab', { name: /^Now/ }).click();
    await expect(title).toBeVisible();

    await page.getByRole('button', { name: 'Start now…' }).click();
    const question = page.getByRole('alertdialog', { name: 'Start "rack r02 firmware" now' });
    await question.getByRole('button', { name: 'Start now', exact: true }).click();
    await expect(
      page.locator('[data-sonner-toast]').filter({ hasText: 'Starting now: c[033-064]' })
    ).toBeVisible();
    await expect(title).toHaveCount(0);
    // They were drained and are in maintenance, by the plan.
    await expect(
      page.getByRole('table', { name: 'Items' }).getByRole('row').filter({ hasText: 'c[033-064]' })
    ).toContainText(/rack r02 firmware \(plan p-\d+, mlefevre\)/);
  });

  test('at 390 px, Planned lists the next 7 days and does not scroll sideways', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });

    await page.goto('/operations?tab=planned');
    const list = page.getByRole('list', { name: 'Next 7 days' });
    await expect(list.getByRole('listitem')).toHaveCount(3);
    await expect(list.getByRole('button')).toHaveText([
      'rack r02 firmware',
      'Storage move',
      'Slurm 24.05.5 on partition gpu',
    ]);
    // The week's calendar gives way to the list.
    await expect(calendar(page)).toBeHidden();
    expect(await scrollWidths(page, 390)).toEqual([]);
  });
});

// What Operations adds to the Overview, on the seeded world. A load builds the
// world again at the time of the run, so the times read here are the run's own.
test.describe('Operations on the Overview', () => {
  /** A tile: the one link its label is in. */
  const tile = (page: Page, label: string) =>
    page.locator('a').filter({ has: page.getByText(label, { exact: true }) });
  /** The Stage badge of each row of Now's table; an empty state, one cell wide, is no row. */
  const badges = (page: Page) =>
    page
      .getByRole('table', { name: 'Items' })
      .locator('tbody tr')
      .evaluateAll((trs) =>
        trs
          .filter((tr) => tr.querySelectorAll('td').length > 1)
          .map((tr) => tr.querySelector('td')!.innerText.split('\n')[0])
      );
  const needs = (page: Page) => page.getByRole('table', { name: 'What needs someone' });

  test('the counter of the news, and the tile of the issues that nobody is on', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(newsCounter(page)).toHaveText('10 new');
    const news = await openNews(page);
    await expect(news.getByRole('listitem')).toHaveCount(6);
    for (const name of ['1 more issue', '2 back in production', '1 note']) {
      await expect(news.getByRole('link', { name, exact: true })).toBeVisible();
    }
    await page.keyboard.press('Escape');
    await expect(news).toHaveCount(0);
    await expect(newsCounter(page)).toBeFocused();

    const issues = tile(page, 'Unassigned issues');
    // The number, then the one of its part in the legend.
    await expect(issues.getByText('5', { exact: true }).first()).toBeVisible();
    await expect(issues.getByText('5 nodes, oldest 3 h (svc4)', { exact: true })).toBeVisible();
  });

  test('"Unassigned issues" opens Now on Detected, with as many rows as it says', async ({
    page,
  }) => {
    await page.goto('/');
    const issues = tile(page, 'Unassigned issues');
    const count = Number(await issues.getByText(/^\d+$/).first().innerText());
    await issues.click();
    await expect(page).toHaveURL(/\/operations\?stage=detected$/);
    // Now is drawn, on that stage, and its counter says what the tile said: so no row below is
    // no rows yet, even at 0.
    const picked = stageButton(page, 'Detected');
    await expect(picked).toHaveAttribute('aria-pressed', 'true');
    await expect(picked).toHaveText(new RegExp(`^Detected\\s+${count}(\\s|$)`), {
      useInnerText: true,
    });
    // That stage only, as many rows as the tile said.
    await expect.poll(() => badges(page)).toEqual(Array.from({ length: count }, () => 'Detected'));
  });

  test('a click on the first row of the list opens its issue in Operations', async ({ page }) => {
    await page.goto('/');
    const first = needs(page).locator('tbody tr').first();
    await expect(first).toContainText('c330');
    await first.click();
    await expect(page).toHaveURL(/\/operations\?issue=c330$/);
    await expect(page.getByRole('dialog')).toContainText('c330');
  });

  test('a rack without power becomes the first row of the list', async ({ page }) => {
    await page.goto('/?director=1');
    const first = needs(page).locator('tbody tr').first();
    await expect(first).toContainText('c330');
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
    // The steps open their own views: stay here. Follow is on with every new world.
    const follow = director.getByRole('switch', { name: /^Follow/ });
    if (await follow.isChecked()) await follow.click();
    await expect(follow).not.toBeChecked();
    const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await director.getByRole('button', { name: 'Start' }).click();
    await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
    // The next step runs what is left of the first at once: the rack is down, whole.
    await director.getByRole('button', { name: 'Next step' }).click();
    await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
    await expect(first).toContainText('Rack r05 is down');
    await expect(first).toContainText('c[129-160] (32, r05)');
  });

  test('the news leads to an issue, and to what is new in Now, from both pages', async ({
    page,
  }) => {
    await page.goto('/');
    await (await openNews(page)).getByRole('link', { name: 'login3' }).click();
    await expect(page).toHaveURL(/\/operations\?issue=login3$/);
    const panel = page.getByRole('dialog').filter({ hasText: 'login3' });
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);

    // On the page that the link leads to, the window closes too.
    const news = await openNews(page);
    await news.getByRole('link', { name: 'All of it in Operations' }).click();
    await expect(page).toHaveURL(/\/operations\?since=visit$/);
    await expect(news).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Remove Since your visit, / })).toBeVisible();
  });

  for (const width of [1440, 390]) {
    test(`"Mark as seen" empties both pages, and neither moves, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/operations');
      await expect(newsCounter(page)).toBeVisible();
      const tabs = page.getByRole('tablist').first();
      const [tabsBefore] = await boxes(page, tabs);
      const overview = async () => {
        await page.goBack();
        await expect(page.getByRole('heading', { name: 'Cluster overview' })).toBeVisible();
      };
      // The Overview first in the history: a reload would forget the visit.
      await page.goto('/');
      await expect(newsCounter(page)).toBeVisible();
      const tiles = page.getByText('Firing alerts', { exact: true }).first();
      const [tilesBefore] = await boxes(page, tiles);
      await (await openNews(page)).getByRole('link', { name: 'All of it in Operations' }).click();
      await expect(page).toHaveURL(/\/operations\?since=visit$/);

      await (await openNews(page)).getByRole('button', { name: 'Mark as seen' }).click();
      await expect(newsCounter(page)).toHaveCount(0);
      await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
      expect((await boxes(page, tabs))[0].y).toBe(tabsBefore.y);
      await overview();
      await expect(newsCounter(page)).toHaveCount(0);
      expect((await boxes(page, tiles))[0].y).toBe(tilesBefore.y);
    });
  }

  test('a long plan reason wraps in the link under the list, and leads to Planned', async ({
    page,
  }) => {
    await page.clock.install({ time: new Date('2026-12-11T09:00:00Z') });
    await page.setViewportSize({ width: 1280, height: 900 });
    // Planned on Saturday 06:00, ahead of the seeded rack r02 firmware at 08:00: the next plan.
    const reason = `Replace the spine switch firmware ${'and verify every uplink '.repeat(5)}end`; // 157 characters: under the dialog's cap of 173
    await page.goto('/operations?tab=planned');
    await page.getByRole('button', { name: 'Plan a maintenance' }).click();
    const dialog = page.getByRole('dialog', { name: 'Plan a maintenance' });
    await dialog.getByLabel('Kind').selectOption('update');
    await dialog.getByLabel('Nodes').fill('c[065-068]');
    await dialog.getByLabel(/^Reason/).fill(reason);
    await dialog.getByLabel('Start time').fill('06:00');
    await dialog.getByRole('button', { name: 'Plan maintenance' }).click();
    await expect(dialog).toHaveCount(0);
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Overview', exact: true })
      .click();

    const plan = page.getByRole('link', { name: /^Next plan: / });
    const card = page.getByRole('region', { name: 'What needs someone' });
    await expect(plan).toHaveText(new RegExp(`^Next plan: .+, ${reason} \\(4 nodes\\)$`));
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 });
      const [c, p] = await boxes(page, card, plan);
      expect(p.x + p.width, `at ${width} px`).toBeLessThanOrEqual(c.x + c.width);
      expect(await scrollWidths(page, width)).toEqual([]);
    }
    await plan.click();
    await expect(page).toHaveURL(/\/operations\?tab=planned$/);
  });
});

// The palette's node actions go through the shared dialog and its guards, on the
// seeded world: c[001-017] are on, so Power reset acts on the 17.
test.describe('Actions from the palette', () => {
  test('as the admin, Power reset on c[001-051] with "51" typed goes in 2 batches, then 51 rows done, and the journal says so', async ({
    page,
  }) => {
    // A gap of 10 s between the two batches, then the last job.
    test.setTimeout(60_000);
    await page.goto('/operations');
    await expect(page.getByRole('heading', { name: 'Operations', level: 1 })).toBeVisible();
    await switchRole(page, 'Admin');

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox').fill('c[001-051]');
    await page.getByRole('option', { name: 'Power reset…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Power reset 51 nodes' });
    await expect(dialog.getByText(/^51 nodes in 2 batches of 50, one every 10 s/)).toBeVisible();
    await dialog.getByRole('textbox', { name: /^Reason/ }).fill('firmware update');
    const confirm = dialog.getByRole('button', { name: 'Power reset 51 nodes' });
    await expect(confirm).toBeDisabled();
    await dialog.getByRole('textbox', { name: /^Type 51 to confirm/ }).fill('51');
    await confirm.click();

    // The last batch waits its turn, then every node is done. The result says it: no toast does.
    await expect(dialog.getByText(/Batch 2 of 2, at \d/)).toHaveCount(1);
    await expect(dialog.getByRole('button', { name: 'Stop the rest' })).toBeVisible();
    await expect(page.getByText('Power reset: 50 of 51 nodes sent')).toHaveCount(0);
    await expect(
      dialog.getByRole('heading', { name: 'Power reset 51 nodes: 51 of 51 done' })
    ).toBeVisible({ timeout: 45_000 });
    const rows = dialog.getByRole('list', { name: 'Nodes' }).getByRole('listitem');
    await expect(rows).toHaveCount(51);
    await expect(rows.filter({ hasText: 'Done' })).toHaveCount(51);

    // One entry for the action, with every host and its batches.
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    await page.getByRole('tab', { name: 'Journal' }).click();
    const entry = page
      .getByRole('table', { name: 'Journal' })
      .getByRole('row')
      .filter({ hasText: 'in 2 batches' });
    await expect(entry).toHaveCount(1);
    await expect(entry).toContainText('c[001-051]');
    await expect(entry).toContainText('firmware update');
  });

  for (const width of [2560, 390]) {
    test(`the result closed, a toast under the header counts the nodes sent and stops the rest, at ${width} px`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/operations');
      await expect(page.getByRole('heading', { name: 'Operations', level: 1 })).toBeVisible();
      await switchRole(page, 'Admin');
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox').fill('c[001-200]');
      await page.getByRole('option', { name: 'Power reset…' }).click();
      const dialog = page.getByRole('dialog', { name: 'Power reset 200 nodes' });
      await dialog.getByRole('textbox', { name: /^Reason/ }).fill('cooling check');
      await dialog.getByRole('textbox', { name: /^Type 200 to confirm/ }).fill('200');
      await dialog.getByRole('button', { name: 'Power reset 200 nodes' }).click();
      await dialog.getByRole('button', { name: 'Close', exact: true }).last().click();

      const toasts = page.getByRole('region', { name: /^Power changes being sent/ });
      await expect(toasts.getByText(/^Power reset: \d+ of 200 nodes sent$/)).toBeVisible();
      // It comes down from the edge of the screen.
      await expect(async () => {
        const [header, toast] = await boxes(
          page,
          page.getByRole('banner'),
          toasts.getByRole('listitem')
        );
        expect(toast.y).toBeGreaterThanOrEqual(header.y + header.height);
      }).toPass({ timeout: 5_000 });
      expect(await scrollWidths(page, width)).toEqual([]);

      await toasts.getByRole('button', { name: 'Stop the rest' }).click();
      await expect(toasts.getByRole('listitem')).toHaveCount(0);
      await page.getByRole('tab', { name: 'Journal' }).click();
      await expect(page.getByText('Power reset not sent').first()).toBeVisible();
    });
  }
});

// The issue panel and the silences on the seeded world: a click on a row opens `?issue=<node>`, and
// the node menus act on the nodes checked in it.
test.describe('The issue panel', () => {
  const table = (page: Page) => page.getByRole('table', { name: 'Items' });
  const rowOf = (page: Page, nodes: string) =>
    table(page)
      .getByRole('row')
      .filter({ has: page.getByText(nodes, { exact: true }) });
  const panel = (page: Page, name: RegExp | string) => page.getByRole('dialog', { name });

  /** Plays the rack scenario's first step, as the Now tab's storm test does, and stays on Now. */
  async function playRackStep1(page: Page) {
    await page.goto('/operations?director=1');
    await expect(rowOf(page, 'c145')).toBeVisible();
    const director = page.getByRole('region', { name: 'Director' });
    await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
    const follow = director.getByRole('switch', { name: /^Follow/ });
    if (await follow.isChecked()) await follow.click();
    await expect(follow).not.toBeChecked();
    const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
    await director.getByRole('button', { name: 'Start' }).click();
    await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');
    await director.getByRole('button', { name: 'Next step' }).click();
    await expect(steps.nth(1)).toHaveAttribute('aria-current', 'step');
    const storm = table(page).getByRole('row').filter({ hasText: 'Rack r05 is down' });
    await expect(storm).toHaveCount(1);
    return storm;
  }

  test('the panel is 45rem wide, and takes the whole width at 390 px', async ({ page }) => {
    await page.setViewportSize({ width: 1340, height: 900 });
    await page.goto('/operations?issue=c330');
    const drawer = panel(page, /BMC answers/);
    await expect(drawer).toBeVisible();
    await expect.poll(async () => (await drawer.boundingBox())?.width).toBe(720);

    await page.setViewportSize({ width: 390, height: 844 });
    const viewport = await page.evaluate(() => document.documentElement.clientWidth);
    await expect.poll(async () => (await drawer.boundingBox())?.width).toBe(viewport);
  });

  // Under 640 px, the nodes are cards. From 1920 px, the panel is wider and the causes have a column.
  for (const [width, panelWidth, causes] of [
    [700, null, 0],
    [1366, 720, 0],
    [1919, 720, 0],
    [1920, 1024, 1],
    [2560, 1280, 1],
  ] as const) {
    test(`at ${width} px, the panel shows every column of its nodes, and a long cause whole`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/operations?stage=detected&issue=c145');
      const drawer = panel(page, /Services running/);
      const nodes = drawer.getByRole('table', { name: 'Nodes' });
      await expect(nodes.getByRole('columnheader', { name: 'Cause' })).toHaveCount(causes);
      if (panelWidth !== null) {
        await expect.poll(async () => (await drawer.boundingBox())?.width).toBe(panelWidth);
      }
      const cause = nodes.getByTitle(/^Services running \(services\) latched .* ago$/);
      const whole = async () => {
        await expect(nodes.getByRole('columnheader', { name: 'Who' })).toBeInViewport({ ratio: 1 });
        await expect(nodes.getByText('unassigned')).toBeInViewport({ ratio: 1 });
        // Read without a hover: nothing of it is cut, by itself or by its cell.
        expect(
          await cause.evaluate((el) => {
            const text = document.createRange();
            text.selectNodeContents(el);
            const cell = el.closest('td')!.getBoundingClientRect();
            const { right, bottom } = text.getBoundingClientRect();
            return el.scrollWidth <= el.clientWidth && right <= cell.right && bottom <= cell.bottom;
          })
        ).toBe(true);
      };
      await whole();
      // A site names its alerts as it likes: longer than any of the demo, in one word.
      const long = `${'NodePowerSupplyRedundancyLostAboveVendorThreshold'.repeat(2)} on both feeds`;
      const before = (await cause.boundingBox())!.height;
      await cause.evaluate((el, text) => void (el.textContent = text), long);
      await expect(cause).toHaveText(long);
      expect((await cause.boundingBox())!.height).toBeGreaterThan(before);
      await whole();
    });
  }

  test('a click on c330 opens its panel; Drain… takes the node for you and the thread says so', async ({
    page,
  }) => {
    await page.goto('/operations');
    await rowOf(page, 'c330').getByRole('cell').nth(2).click();
    await expect(page).toHaveURL(/[?&]issue=c330(&|$)/);
    const drawer = panel(page, /BMC answers/);
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: /^Drain…/ }).click();
    const dialog = panel(page, 'Drain c330');
    await expect(dialog.getByRole('textbox', { name: /^Reason/ })).toHaveValue(
      'BMC answers (bmc), '
    );
    await expect(dialog.getByRole('list', { name: /impact/i })).toBeVisible();
    await dialog.getByRole('textbox', { name: /^Reason/ }).fill('BMC answers (bmc), drained');
    await dialog.getByRole('button', { name: 'Drain c330' }).click();
    await expect(dialog.getByRole('list', { name: 'Nodes' }).getByRole('listitem')).toHaveCount(1);
    await expect(dialog.getByRole('list', { name: 'Nodes' })).toContainText('c330');
    await expect(dialog.getByRole('list', { name: 'Nodes' })).toContainText('Done');
    // The result says what the action took.
    await expect(dialog.getByText('c330 is now assigned to you.')).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();

    // The action took the free node: the item is Assigned by jdoe.
    await expect(rowOf(page, 'c330').getByText('Assigned', { exact: true })).toBeVisible();
    await expect(rowOf(page, 'c330').getByText('you', { exact: true })).toBeVisible();
    // The thread shows the action.
    const thread = drawer.getByRole('list', { name: 'Thread' });
    await expect(thread).toContainText('c330 Drain: BMC answers (bmc), drained');
    await expect(thread).toContainText('jdoe');
  });

  test('in a comment, Shift+Enter adds a line and Enter sends, and the thread keeps the lines', async ({
    page,
  }) => {
    await page.goto('/operations?issue=c330');
    const drawer = panel(page, /BMC answers/);
    const field = drawer.getByRole('textbox', { name: 'Add a comment' });
    const comments = drawer.getByRole('list', { name: 'Thread' }).getByRole('listitem');
    await field.click();
    await page.keyboard.type('BMC board ordered');
    await page.keyboard.press('Shift+Enter');
    await page.keyboard.type('due on Monday');
    await expect(field).toHaveValue('BMC board ordered\ndue on Monday');
    await page.keyboard.press('Enter');
    await expect(field).toHaveValue('');
    const typed = comments.filter({ hasText: 'BMC board ordered' });
    // The text as it is drawn: a folded line break would be a space here.
    await expect(typed).toContainText(/BMC board ordered\s+due on Monday/);
    expect(await typed.innerText()).toContain('BMC board ordered\ndue on Monday');

    // Several lines at once, as a paste puts them.
    await page.keyboard.insertText('ping: 2 of 3 lost\nssh: refused');
    await expect(field).toHaveValue('ping: 2 of 3 lost\nssh: refused');
    await page.keyboard.press('Enter');
    const pasted = comments.filter({ hasText: 'ping: 2 of 3 lost' });
    await expect(pasted).toBeVisible();
    expect(await pasted.innerText()).toContain('ping: 2 of 3 lost\nssh: refused');
  });

  test.describe('on a touch screen', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('Enter adds a line to a comment, and the button sends it', async ({ page }) => {
      await page.goto('/operations?issue=c330');
      expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
      const drawer = panel(page, /BMC answers/);
      const field = drawer.getByRole('textbox', { name: 'Add a comment' });
      await field.tap();
      await page.keyboard.type('BMC board ordered');
      await page.keyboard.press('Enter');
      await page.keyboard.type('due on Monday');
      await expect(field).toHaveValue('BMC board ordered\ndue on Monday');
      await drawer.getByRole('button', { name: 'Comment', exact: true }).tap();
      await expect(field).toHaveValue('');
      await expect(
        drawer.getByRole('listitem').filter({ hasText: 'BMC board ordered' })
      ).toBeVisible();
    });
  });

  test('on the storm item, Start maintenance… asks for "32" and Confirm waits for it', async ({
    page,
  }) => {
    const storm = await playRackStep1(page);
    await storm.getByRole('cell').nth(2).click();
    const drawer = panel(page, /Rack r05 is down/);
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: /^Start maintenance…/ }).click();
    const dialog = panel(page, /^Start maintenance on/);
    await dialog.getByRole('textbox', { name: /^Reason/ }).fill('Rack r05 is down, power back');
    const confirm = dialog.getByRole('button', { name: 'Start maintenance on 32 nodes' });
    await expect(confirm).toBeDisabled();
    const typed = dialog.getByRole('textbox', { name: /^Type 32 to confirm/ });
    await typed.fill('31');
    await expect(confirm).toBeDisabled();
    await typed.fill('32');
    await expect(confirm).toBeEnabled();
  });

  test('as an operator, Power on the storm item is disabled: "Admin only on more than one node."', async ({
    page,
  }) => {
    const storm = await playRackStep1(page);
    await storm.getByRole('cell').nth(2).click();
    const drawer = panel(page, /Rack r05 is down/);
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: 'Power', exact: true }).click();
    const powerOn = page.getByRole('menuitem', { name: /^Power on/ });
    await expect(powerOn).toBeDisabled();
    await expect(powerOn).toContainText('Admin only on more than one node.');
  });

  test('Silence on c145 for 1 h, every alert of the node: the Alerts page shows it silenced', async ({
    page,
  }) => {
    await page.goto('/operations');
    await rowOf(page, 'c145').getByRole('cell').nth(2).click();
    const drawer = panel(page, /Services running/);
    await expect(drawer).toBeVisible();

    await drawer.getByRole('button', { name: 'Actions' }).click();
    await page.getByRole('menuitem', { name: /^Silence…/ }).click();
    const dialog = panel(page, /^Silence/);
    // The radio's input sits under its label: click the label, then read the input.
    await dialog.getByText('Every alert of this node', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: 'Every alert of this node' })).toBeChecked();
    await dialog.getByText('1 h', { exact: true }).click();
    await expect(dialog.getByRole('radio', { name: '1 h', exact: true })).toBeChecked();
    await dialog.getByRole('textbox', { name: /^Comment/ }).fill('c145 under watch');
    await dialog.getByRole('button', { name: 'Create silence' }).click();
    await expect(dialog.getByText(/Silence \S+ created/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();

    // The silence lives in the simulated store: go to Alerts without a load.
    await page
      .getByRole('navigation', { name: 'Main navigation' })
      .getByRole('link', { name: 'Alerts', exact: true })
      .click();
    await page.getByRole('radio', { name: /^Silenced/ }).click();
    await expect(page.locator('[data-alert-fp]').filter({ hasText: 'c145' }).first()).toBeVisible();
  });
});

// c098 is drained, and mlefevre's note of the day before is in its Journal and in its thread.
test.describe('Remove text…', () => {
  const NOTE = 'IB port 1 errors climb, cable to check';
  const WHY = 'it held a password';

  /** From the "…" of the note to the removal, by keyboard alone, as an admin. */
  async function removeByKeyboard(page: Page) {
    const more = page.getByRole('button', { name: /^More on the note by mlefevre, / });
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Remove text…' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Remove the text of this note' });
    await expect(dialog).toContainText(NOTE);
    // Escape gives it up, and the focus is where it was.
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(more).toBeFocused();

    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem', { name: 'Remove text…' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog.getByRole('textbox', { name: /^Reason/ })).toBeFocused();
    await page.keyboard.type(WHY);
    await page.keyboard.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(more).toHaveCount(0);
  }

  test("in a host's Journal, by keyboard: the line stays, without its text", async ({ page }) => {
    await page.goto('/hosts/c098/journal');
    const line = page
      .getByRole('list', { name: 'Journal of c098' })
      .getByRole('listitem')
      .filter({ hasText: 'mlefevre' });
    await expect(line).toContainText(NOTE);
    await expect(page.getByRole('button', { name: /^More on/ })).toHaveCount(0);
    await switchRole(page, 'Admin');
    await removeByKeyboard(page);
    await expect(line).toContainText(new RegExp(`Text removed by jdoe, .+: ${WHY}`));
    await expect(page.getByText(NOTE)).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
  });

  test('in a thread, by keyboard: the panel stays, and the removal is in the Journal', async ({
    page,
  }) => {
    // The role first: the panel covers the user menu.
    await page.goto('/operations?q=c098');
    await switchRole(page, 'Admin');
    // Not on its nodes, which are a link of their own.
    await page
      .getByRole('table', { name: 'Items' })
      .getByText(/^Slurm: drained/)
      .click();
    const panel = page.getByRole('dialog').filter({ hasText: 'Thread' });
    const thread = panel.getByRole('list', { name: 'Thread' });
    await expect(thread).toContainText(NOTE);
    await removeByKeyboard(page);
    await expect(thread).toContainText(new RegExp(`Text removed by jdoe, .+: ${WHY}`));
    await expect(thread).toContainText(`Removed the text of a note by mlefevre: ${WHY}`);
    await expect(panel.getByRole('heading', { name: 'Thread' })).toBeFocused();

    await page.getByRole('tab', { name: 'Journal' }).click();
    const removal = page
      .getByRole('table', { name: 'Journal' })
      .getByRole('row')
      .filter({ hasText: 'Removed the text of a note by mlefevre' });
    await expect(removal).toContainText('Removal');
    await expect(removal).toContainText('c098');
    await expect(removal).toContainText('you');
  });

  test("at 390 px, a host's Journal does not scroll sideways for an admin", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/hosts/c098/journal');
    await switchRole(page, 'Admin');
    await expect(page.getByRole('button', { name: /^More on the note/ })).toBeVisible();
    expect(await scrollWidths(page, 390)).toEqual([]);
  });
});

test('at 1280 px, the button of a row leaves its last update readable', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/operations');
  const rows = page.getByRole('table', { name: 'Items' }).locator('tbody tr');
  await expect(rows.getByRole('button', { name: /^Assign to me/ }).first()).toBeVisible();
  // The room of the text, whatever it says: that of a short one is as wide.
  const over = await rows.evaluateAll((all) =>
    all.flatMap((row) => {
      const button = row.querySelector('td:last-child button');
      const cell = row.querySelector('td:nth-last-child(2)');
      if (!button || !cell?.firstElementChild) return [];
      const box = cell.firstElementChild;
      const end =
        box.getBoundingClientRect().right - parseFloat(getComputedStyle(box).paddingRight);
      return end > button.getBoundingClientRect().left ? [button.textContent] : [];
    })
  );
  expect(over).toEqual([]);
});
