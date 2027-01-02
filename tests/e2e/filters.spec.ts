import { expect, test, type Locator, type Page } from '@playwright/test';

// Types a word, steps the caret back into it, types more, and checks the field kept every key
// and the caret after the inserted text, with the value in the URL.
async function typeInTheMiddle(page: Page, field: Locator, param: string) {
  await field.click();
  await page.keyboard.type('abcdef');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await page.keyboard.type('XYZ');
  await expect(field).toHaveValue('abcXYZdef');
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(6);
  await expect(page).toHaveURL(new RegExp(`[?&]${param}=abcXYZdef(&|$)`));
  // Still there once the URL has settled.
  await expect(field).toHaveValue('abcXYZdef');
  expect(await field.evaluate((el: HTMLInputElement) => el.selectionStart)).toBe(6);
}

test('the Alerts search keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/alerts');
  await typeInTheMiddle(page, page.getByLabel('Filter alerts'), 'q');
});

test('the Logs line filter keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/logs');
  await typeInTheMiddle(page, page.getByLabel('Line contains'), 'contains');
});

test('the Hosts search keeps the caret when typing in the middle', async ({ page }) => {
  await page.goto('/hosts');
  await typeInTheMiddle(page, page.getByRole('textbox', { name: /^Search the/ }), 'q');
});

test('a saved Alerts filter survives a reload and opens from the Saved menu', async ({ page }) => {
  await page.goto('/alerts?state=firing&q=disk');
  await page.getByRole('button', { name: 'Save filter' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Disk problems');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(dialog).toBeHidden();

  // Another set of filters, then the same page after a reload: the filter is still saved.
  await page.goto('/alerts');
  await page.reload();
  await expect(page.getByLabel('Filter alerts')).toHaveValue('');
  await page.getByRole('button', { name: /^Saved/ }).click();
  await page.getByRole('menuitem', { name: 'Disk problems' }).click();
  await expect(page).toHaveURL(/\/alerts\?state=firing&q=disk$/);
  await expect(page.getByLabel('Filter alerts')).toHaveValue('disk');
});

// A slow machine commits the router's state late. Two changes made one after the other must both
// reach the URL, whatever the commit has caught up with.
async function throttleCpu(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 });
}

test('two Alerts filter changes in a row both reach the URL on a slow machine', async ({
  page,
}) => {
  await page.goto('/alerts');
  await throttleCpu(page);
  await page.getByRole('group', { name: 'Severity' }).getByRole('button').first().click();
  await page.getByRole('radio', { name: 'Firing' }).click();
  await expect(page).toHaveURL(/[?&]state=firing(&|$)/);
  await expect(page).toHaveURL(/[?&]severity=/);
});

test('the Rack filter of Logs keeps the lines of its hosts alone', async ({ page }) => {
  await page.goto('/logs');
  await page.getByLabel('Rack').selectOption('r05');
  await expect(page).toHaveURL(/rack=r05/);
  await expect(page.getByText('host=~"c129|c130|c131|c132|…"')).toBeVisible();
  const lines = page.getByRole('log', { name: 'Host logs' });
  await expect(lines.getByText(/^c1\d\d$/).first()).toBeVisible();
  const hosts = await lines.getByText(/^[a-z]+\d+$/).allTextContents();
  expect(hosts.length).toBeGreaterThan(0);
  for (const host of hosts) expect(host).toMatch(/^c(129|1[345]\d|160)$/);
});

test('two Logs filter changes in a row both reach the URL on a slow machine', async ({ page }) => {
  await page.goto('/logs');
  await throttleCpu(page);
  await page.getByRole('group', { name: 'Level' }).getByRole('button').first().click();
  await page.getByLabel('Time range').selectOption('1h');
  await expect(page).toHaveURL(/[?&]range=1h(&|$)/);
  await expect(page).toHaveURL(/[?&]level=/);
});

test('the Save dialog opens on its name, and the focus comes back to Save filter', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  const save = page.getByRole('button', { name: 'Save filter' });
  await save.click();
  const name = page.getByRole('dialog').getByLabel('Name');
  await expect(name).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(save).toBeFocused();
  await save.click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(save).toBeFocused();
});

test('a saved filter opens from the Saved menu with the keyboard, in one step', async ({
  page,
}) => {
  await page.goto('/alerts?state=firing');
  await page.getByRole('button', { name: 'Save filter' }).click();
  await page.keyboard.press('Enter');
  await page.goto('/alerts');
  await page.getByRole('button', { name: /^Saved/ }).focus();
  await page.keyboard.press('Enter');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/alerts\?state=firing$/);
  // One entry, not two: Back leaves the page for the one before.
  await page.goBack();
  await expect(page).toHaveURL(/\/alerts$/);
});

test('/ focuses the search field of Hosts, Alerts and Logs', async ({ page }) => {
  const fields = [
    ['/hosts', page.getByRole('textbox', { name: /^Search the/ })],
    ['/alerts', page.getByLabel('Filter alerts')],
    ['/logs', page.getByLabel('Line contains')],
  ] as const;
  for (const [path, field] of fields) {
    await page.goto(path);
    await expect(field).toBeVisible();
    await page.keyboard.press('/');
    await expect(field).toBeFocused();
    await expect(field).toHaveValue('');
  }
});

test("goes from a host's probes to the hosts of a group, back, then to the Groups tab", async ({
  page,
}) => {
  await page.goto('/hosts/g042/probes');
  const card = page.getByRole('region', { name: 'Where the probes come from' });
  await card.getByRole('link', { name: '16 hosts of rack_g03' }).click();
  await expect(page).toHaveURL(/\/hosts\?group=rack_g03$/);
  await expect(page.getByText('16 of 488 hosts')).toBeVisible();
  const names = page.getByRole('table').locator('tbody tr td:nth-child(2)');
  await expect(names).toHaveText(Array.from({ length: 16 }, (_, i) => `g0${i + 33}`));

  await page.goBack();
  await expect(page).toHaveURL(/\/hosts\/g042\/probes$/);
  await expect(card).toBeVisible();

  await page.goForward();
  await page.getByRole('tab', { name: /^Groups/ }).click();
  await expect(page).toHaveURL(/[?&]tab=groups(&|$)/);
  const groups = page.getByRole('table', { name: 'Groups' });
  await expect(groups.locator('tbody tr')).toHaveCount(12);
  // The link of the name covers the row: a click beside any text follows it.
  await groups.getByRole('link', { name: 'fn_storage' }).click();
  await expect(page).toHaveURL(/\/hosts\?group=fn_storage$/);
  await expect(page.getByText('26 of 488 hosts')).toBeVisible();
});

// The link of a row lies over its cells: what has a tooltip must be above it, for the pointer too.
test('the on-fail command and a dashed probe open their tooltip, and a click on them stays', async ({
  page,
}) => {
  await page.goto('/hosts?tab=groups');
  const row = (name: string) =>
    page
      .getByRole('table', { name: 'Groups' })
      .getByRole('row')
      .filter({ has: page.getByRole('link', { name, exact: true }) });
  for (const [group, text, tip] of [
    ['fn_gpu', 'Yes, drain', /^sudo \/usr\/bin\/scontrol update .* state=drain /],
    ['hw_dell_r660', 'check_bmc', /^Runs on the management host$/],
  ] as const) {
    const word = row(group).getByText(text);
    await word.click();
    const tooltip = page.locator('[role="tooltip"].opacity-100');
    await expect(tooltip).toHaveText(tip);
    await expect(page).toHaveURL(/\/hosts\?tab=groups$/);
    await page.getByRole('heading', { level: 1 }).click();
  }
  // The same click on a cell with no tooltip follows the row. `force`, since the link lies over it.
  await row('fn_gpu').getByRole('cell').last().click({ force: true });
  await expect(page).toHaveURL(/\/hosts\?group=fn_gpu$/);
});
