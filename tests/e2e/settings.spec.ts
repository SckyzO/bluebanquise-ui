import { expect, test, type Locator, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import {
  boxes,
  expectNoSidewaysScroll,
  chooseOwnStyle,
  openSettings,
  SETTINGS_TAB_LABELS,
  switchRole,
} from './helpers';

test("an admin's Grafana link reaches the Open in Grafana toast", async ({ page }) => {
  await openSettings(page, 'general');

  await page.getByRole('textbox', { name: 'Grafana' }).fill('http://grafana.example:3000/d/x/node');
  await page.getByRole('button', { name: 'Save' }).click();

  // The override is saved in the browser; a load resets the role to operator, enough for the host page.
  await page.goto('/hosts/c017');
  await page.getByRole('button', { name: 'Open in Grafana' }).click();
  await expect(
    page.getByText('Would open http://grafana.example:3000/d/x/node?var-host=c017')
  ).toBeVisible();
});

test('an admin saves a new cluster name, and the sidebar shows it', async ({ page }) => {
  await openSettings(page, 'general');

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  // Nothing is applied until Save. Discard shows only while there is something to drop ("Unsaved
  // changes" is also on the tab).
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();
  const brand = page.getByRole('link', { name: /^BlueBanquise UI/ });
  await expect(brand).not.toContainText('orion');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(brand).toContainText('orion');
});

test('an emptied link leaves the sidebar, and stays out after a reload', async ({ page }) => {
  await openSettings(page, 'general');
  const tools = page.getByRole('navigation', { name: 'Main navigation' });
  const thanos = tools.getByText('Thanos', { exact: true });
  await expect(thanos).toBeVisible();

  await page.getByRole('textbox', { name: 'Thanos' }).fill('');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Configuration saved')).toBeVisible();
  await expect(thanos).toHaveCount(0);

  await page.reload();
  await expect(tools.getByText('Prometheus', { exact: true })).toBeVisible();
  await expect(thanos).toHaveCount(0);
});

test('a new link is not in error until a field of it is left', async ({ page }) => {
  await openSettings(page, 'general');
  const card = page.getByRole('region', { name: 'Custom links' });
  await card.getByRole('button', { name: 'Add a link' }).click();
  const name = card.locator('#config-customLinks-0-name');
  await expect(name).toBeVisible();
  await expect(card.locator('[aria-invalid="true"]')).toHaveCount(0);
  await name.focus();
  await page.keyboard.press('Tab');
  await expect(card.getByText('Enter a name')).toBeVisible();
  await expect(card.getByText('Enter an http or https URL')).toHaveCount(0);
});

test('a slow click that leaves a new link still lands', async ({ page }) => {
  await openSettings(page, 'general');
  const card = page.getByRole('region', { name: 'Custom links' });
  const add = card.getByRole('button', { name: 'Add a link' });
  await add.click();
  await card.locator('#config-customLinks-0-name').focus();
  await add.scrollIntoViewIfNeeded();
  const [before] = await boxes(page, add);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await expect(add).toBeFocused();
  await expect(card.getByText('Enter a name')).toHaveCount(0);
  await page.mouse.up();
  await expect(card.locator('#config-customLinks-1-name')).toBeVisible();
  await expect(card.getByText('Enter a name')).toHaveCount(1);
});

for (const width of [1920, 390]) {
  test(`the help of a section opens and closes from the keyboard at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSettings(page, 'operations');
    const button = page.getByRole('button', { name: 'Help, Age colors' });
    await button.focus();
    await page.keyboard.press('Enter');
    const help = page.getByRole('dialog', { name: 'Help, Age colors' });
    await expect(help).toContainText('operations.noUpdateMin');
    await expect(help.getByRole('link')).toHaveAttribute(
      'href',
      'https://sckyzo.github.io/bluebanquise-ui/configure/settings/#age-colors'
    );
    if (width === 390) {
      await expectNoSidewaysScroll(page.getByRole('region', { name: 'Age colors' }), help);
    }
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    await expect(button).toBeFocused();
  });
}

test('the banner of the demo has as much room above as below', async ({ page }) => {
  await openSettings(page, 'general');
  const banner = page
    .getByText(/^Demo\. Changes are saved/)
    .locator('xpath=ancestor::*[contains(@class,"mt-6")][1]');
  const [tabs, box, card] = await boxes(
    page,
    page.getByRole('tablist'),
    banner,
    page.getByRole('region', { name: 'Cluster', exact: true })
  );
  expect(Math.round(box.y - (tabs.y + tabs.height))).toBe(24);
  expect(Math.round(card.y - (box.y + box.height))).toBe(24);
});

// Adds two links in Settings, General; the row ids are those of the Repeater in GeneralTab.
async function addLinks(page: Page) {
  const card = page.getByRole('region', { name: 'Custom links' });
  await card.getByRole('button', { name: 'Add a link' }).click();
  await card.locator('#config-customLinks-0-name').fill('Wiki');
  await card.locator('#config-customLinks-0-url').fill('https://wiki.example.org/cluster');
  await card.getByRole('button', { name: 'Add a link' }).click();
  await card.locator('#config-customLinks-1-name').fill('Ticketing');
  await card.locator('#config-customLinks-1-url').fill('https://tickets.example.org');
  return card;
}

test('an admin adds a link in General, saves, and the sidebar shows it', async ({ page }) => {
  await openSettings(page, 'general');
  const card = await addLinks(page);
  const operatorsOnly = card.getByRole('switch', { name: /^Operators only, Ticketing/ });
  await operatorsOnly.click();
  await expect(operatorsOnly).toBeChecked();

  const wiki = page.getByText('Wiki', { exact: true });
  await expect(wiki).toHaveCount(0);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(wiki).toBeVisible();
  await expect(page.getByText('Ticketing', { exact: true })).toBeVisible();

  await wiki.click();
  await expect(page.getByText('Would open https://wiki.example.org/cluster')).toBeVisible();
});

test('a viewer sees the plain link and never the operators-only one', async ({ page }) => {
  await openSettings(page, 'general');
  const card = await addLinks(page);
  await card.getByRole('switch', { name: /^Operators only, Ticketing/ }).click();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(page.getByText('Ticketing', { exact: true })).toBeVisible();

  await switchRole(page, 'Viewer');
  await expect(page.getByText('Wiki', { exact: true })).toBeVisible();
  await expect(page.getByText('Ticketing', { exact: true })).toHaveCount(0);
});

test('All icons loads the full set and a picked full-set icon shows in the sidebar after Save', async ({
  page,
}) => {
  await openSettings(page, 'general');
  const card = await addLinks(page);
  await card.getByRole('button', { name: /^Icon, Wiki/ }).click();
  const panel = page.getByRole('dialog', { name: 'Icon, Wiki' });
  await expect(panel.getByRole('button', { name: 'a-arrow-down' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'All icons' }).click();
  await panel.getByRole('button', { name: 'a-arrow-down' }).click();
  await expect(card.getByRole('button', { name: 'Icon, Wiki a-arrow-down' })).toBeVisible();

  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  const wiki = page
    .getByRole('navigation', { name: 'Main navigation' })
    .getByRole('button', { name: 'Wiki' });
  await expect(wiki.locator('svg.lucide-a-arrow-down')).toBeVisible();
});

test.describe('custom links on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('General does not scroll sideways at 390 px with two links', async ({ page }) => {
    await openSettings(page, 'general');
    const card = await addLinks(page);
    await expect(card).toBeVisible();
    await expectNoSidewaysScroll(card, page.getByRole('tabpanel'));
  });
});

test('Enter in a field saves, says so, and the focus stays on the field', async ({ page }) => {
  await openSettings(page, 'general');

  const name = page.getByRole('textbox', { name: 'Cluster name' });
  await name.fill('orion');
  await name.press('Enter');
  await expect(page.getByText('Configuration saved')).toBeVisible();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(name).toBeFocused();
});

// 240.4 guards the commit of NumberInput 0.17 on Enter (`integer`: only the commit makes it 240).
// 9999 guards the clamp on Enter, which already held on 0.16 through the form's blur.
for (const [typed, stored] of [
  ['240.4', 240],
  ['9999', 2880],
] as const) {
  test(`Enter on ${typed} in an Operations number field saves ${stored}, once`, async ({
    page,
  }) => {
    await openSettings(page, 'operations');
    await page.evaluate(() => {
      const original = Storage.prototype.setItem;
      (window as unknown as { configWrites: number }).configWrites = 0;
      Storage.prototype.setItem = function (key: string, value: string) {
        if (key === 'bbui.config')
          (window as unknown as { configWrites: number }).configWrites += 1;
        original.call(this, key, value);
      };
    });

    const red = page.getByRole('spinbutton', { name: 'Age turns red at' });
    await red.fill(typed);
    await red.press('Enter');
    await expect(page.getByText('Configuration saved')).toHaveCount(1);
    await expect(red).toHaveValue(String(stored));
    await expect(red).toBeFocused();
    // A second save would come in a later render: the count must stay at one, and so the toast.
    await expect
      .poll(() => page.evaluate(() => (window as unknown as { configWrites: number }).configWrites))
      .toBe(1);
    await expect(page.getByText('Configuration saved')).toHaveCount(1);
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem('bbui.config') ?? '{}').operations)
    ).toEqual({ ageRedMin: stored });
  });
}

test('Keep editing after the palette gives the focus back to the field that had it', async ({
  page,
}) => {
  await openSettings(page, 'general');

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('alerts');
  await page
    .getByRole('option', { name: /Alerts/ })
    .first()
    .click();
  await page
    .getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    .getByRole('button', { name: 'Keep editing' })
    .click();
  await expect(page.getByRole('textbox', { name: 'Cluster name' })).toBeFocused();
});

test('a palette jump stopped by unsaved changes puts the focus in the question', async ({
  page,
}) => {
  await openSettings(page, 'general');

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox').fill('alerts');
  await page
    .getByRole('option', { name: /Alerts/ })
    .first()
    .click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  // Not on the form behind it, where Enter would save.
  await expect(ask.locator(':focus')).toHaveCount(1);
});

for (const width of [2560, 390]) {
  test(`a widget chosen in Settings is on the Overview after Save, not before, at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1270 });
    await openSettings(page, 'pages');
    const choose = page.getByRole('button', { name: 'Choose the map and the widgets' });
    const drawer = page.getByRole('dialog', { name: 'Widgets' });
    await choose.click();
    await expect(drawer.getByRole('heading', { name: 'Widgets' })).toBeFocused();
    await drawer.getByRole('button', { name: 'Add Storage', exact: true }).click();
    await drawer.getByRole('switch', { name: 'Cluster map' }).click();
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(drawer).toHaveCount(0);
    await expect(choose).toBeFocused();
    await expect(page.getByText('Load and power, What happened, Storage')).toBeVisible();
    await expect(page.getByText('2 changes not saved, on Pages')).toBeVisible();

    // Another tab of the browser has what is applied.
    const overview = await page.context().newPage();
    const card = (name: string) => overview.getByRole('region', { name, exact: true });
    await overview.goto('/');
    await expect(card('Cluster map')).toBeVisible();
    await expect(card('Storage')).toHaveCount(0);

    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Configuration saved')).toBeVisible();
    await expect(card('Storage')).toBeVisible();
    await expect(card('Cluster map')).toHaveCount(0);
  });
}

for (const width of [2560, 1920, 1366, 1280]) {
  test(`the open drawer of the widgets leaves the save bar whole at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    await openSettings(page, 'pages');
    const choose = page.getByRole('button', { name: 'Choose the map and the widgets' });
    const drawer = page.getByRole('dialog', { name: 'Widgets' });
    const bar = page.getByRole('region', { name: 'Unsaved changes' });
    const isBeside = () =>
      expect(async () => {
        const [left, right] = await boxes(page, bar, drawer);
        expect(left.x + left.width).toBeLessThan(right.x);
        // A trial click fails on a button that something covers.
        for (const name of ['Discard', 'Save changes'])
          await bar.getByRole('button', { name }).click({ trial: true, timeout: 1000 });
      }).toPass();
    await choose.click();
    await drawer.getByRole('button', { name: 'Add Storage', exact: true }).click();
    await isBeside();
    expect(await axeViolations(page)).toEqual([]);
    const [tight] = await boxes(page, bar);
    await page.keyboard.press('Shift+D');
    await expect(page.getByRole('region', { name: 'Director' })).toBeVisible();
    await isBeside();
    await page.keyboard.press('Shift+D');

    // With the drawer closed, it is as wide as the page again.
    await drawer.getByRole('button', { name: 'Close drawer' }).click();
    await expect(async () => {
      const [whole] = await boxes(page, bar);
      expect(whole.width).toBeGreaterThan(tight.width);
    }).toPass();

    // "Choose…" may be under the drawer: after Save, the focus is in the drawer.
    await choose.click();
    await isBeside();
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Configuration saved')).toBeVisible();
    await expect(drawer.getByRole('heading', { name: 'Widgets' })).toBeFocused();
  });
}

test('Save while the drawer of the widgets slides out does not lose the focus', async ({
  page,
}) => {
  await openSettings(page, 'pages');
  const choose = page.getByRole('button', { name: 'Choose the map and the widgets' });
  await choose.click();
  const drawer = page.getByRole('dialog', { name: 'Widgets' });
  await drawer.getByRole('button', { name: 'Add Storage', exact: true }).click();
  // In the page, so that Save comes before the drawer has slid out.
  const save = await page.getByRole('button', { name: 'Save changes' }).elementHandle();
  const wasLeaving = await drawer
    .getByRole('button', { name: 'Close drawer' })
    .evaluate(async (cross: HTMLElement, button) => {
      cross.click();
      await new Promise(requestAnimationFrame);
      const isLeaving = cross.isConnected && cross.closest('[inert]') !== null;
      (button as HTMLElement).focus();
      (button as HTMLElement).click();
      return isLeaving;
    }, save);
  expect(wasLeaving).toBe(true);
  await expect(page.getByText('Configuration saved')).toBeVisible();
  await expect(choose).toBeFocused();
});

test('leaving Settings with unsaved changes asks first, and a tab switch does not', async ({
  page,
}) => {
  await openSettings(page, 'general');
  const name = page.getByRole('textbox', { name: 'Cluster name' });
  await name.fill('orion');
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });

  // The draft belongs to the page: another tab keeps it, and asks nothing.
  await page.getByRole('tab', { name: 'Pages' }).click();
  await page.getByRole('tab', { name: 'General' }).click();
  await expect(ask).toHaveCount(0);
  await expect(name).toHaveValue('orion');

  await page.getByRole('link', { name: 'Alerts' }).first().click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(name).toHaveValue('orion');
  await page.getByRole('link', { name: 'Alerts' }).first().click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/alerts/);
});

test('a role switch with unsaved changes asks, and the focus returns to the user menu', async ({
  page,
}) => {
  await openSettings(page, 'general');
  const trigger = page.getByRole('button', { name: 'jdoe' });
  const name = page.getByRole('textbox', { name: 'Cluster name' });
  await name.fill('orion');
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });

  await trigger.click();
  await page.getByRole('menuitem', { name: /^Operator:/ }).click();
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(name).toHaveValue('orion');

  await trigger.click();
  await page.getByRole('menuitem', { name: /^Operator:/ }).click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(ask).toHaveCount(0);
  // Settings is the admin's: anyone else lands on Profile, which takes the focus as any new page
  // does (its heading, or `main`).
  await expect(page).toHaveURL(/\/profile/);
  await expect
    .poll(() =>
      page.evaluate(() => document.querySelector('main')?.contains(document.activeElement))
    )
    .toBe(true);
});

test('each tab opens from its URL, and an old link lands on its tab', async ({ page }) => {
  await openSettings(page, 'general');
  // A goto would load the page again and reset the role to operator: the URL changes in the page,
  // and the router reads it on popstate, as it does for Back.
  const visit = (url: string) =>
    page.evaluate((url) => {
      history.pushState(null, '', url);
      dispatchEvent(new PopStateEvent('popstate'));
    }, url);
  const selected = (label: string) =>
    expect(page.getByRole('tab', { name: label })).toHaveAttribute('aria-selected', 'true');

  for (const [key, label] of Object.entries(SETTINGS_TAB_LABELS)) {
    await visit(`/settings?tab=${key}`);
    await selected(label);
  }

  // The sections of the old Configuration tab, by their anchor.
  await visit('/settings?tab=configuration#operations');
  await expect(page).toHaveURL(/\/settings\?tab=operations$/);
  await selected('Operations');
  await visit('/settings?tab=configuration#node-map-style');
  await expect(page).toHaveURL(/\/settings\?tab=node-map$/);
  await selected('Node map');
});

// The computed color of a CSS value, read in the page: a variable or a color name becomes the same
// rgb() string the mark's own style resolves to.
const colorOf = (page: Page, value: string) =>
  page.evaluate((v) => {
    const probe = document.createElement('i');
    probe.style.color = v;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, value);

const isRound = (mark: Locator) =>
  mark.evaluate((el) => {
    const s = getComputedStyle(el);
    return parseFloat(s.borderTopLeftRadius) >= parseFloat(s.height) / 2;
  });

test("an admin's style override shows on the map, the partitions and a Hosts badge after a reload", async ({
  page,
}) => {
  // The first load only: the reload then reads what the admin saved.
  await page.addInitScript(() => {
    if (sessionStorage.getItem('seeded') !== null) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem(
      'bbui.config',
      JSON.stringify({
        nodeMapStyle: {
          preset: 'bluebanquise',
          states: { slurm: { mix: { intent: 'orange', fill: 'solid', shape: 'circle' } } },
        },
      })
    );
  });
  await page.goto('/slurm');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();

  const mixed = page.getByRole('button', { name: /, Mixed/ }).first();
  const mark = mixed.locator('span').first();
  const orange = await colorOf(page, 'var(--color-category-orange)');
  await expect(mark).toHaveCSS('background-color', orange);

  // The partitions list: Mixed's swatch is round.
  const swatch = page
    .getByRole('listitem')
    .filter({ hasText: /^Mixed \d+$/ })
    .first()
    .locator('.forced-color-adjust-none');
  await expect(swatch).toBeVisible();
  expect(await isRound(swatch)).toBe(true);

  // A Hosts badge: the icon of a Mixed host's Slurm cell is round.
  const label = (await mixed.getAttribute('aria-label')) ?? '';
  const host = label.split(',')[0];
  await page.goto(`/hosts?nodes=${host}`);
  const badgeMark = page
    .getByRole('row')
    .filter({ hasText: host })
    .getByRole('cell')
    .filter({ hasText: 'Mixed' })
    .locator('.forced-color-adjust-none');
  await expect(badgeMark).toBeVisible();
  expect(await isRound(badgeMark)).toBe(true);
});

test('a colorblind config.json paints Allocated in blue', async ({ page }) => {
  await page.route('**/config.json', (route) =>
    route.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({ nodeMapStyle: { preset: 'colorblind' } }),
    })
  );
  await page.goto('/slurm');
  await expect(page.getByRole('heading', { name: 'Slurm', level: 1 })).toBeVisible();
  const alloc = page
    .getByRole('button', { name: /, Allocated/ })
    .first()
    .locator('span')
    .first();
  const idle = page
    .getByRole('button', { name: /, Idle/ })
    .first()
    .locator('span')
    .first();
  await expect(alloc).toBeVisible();
  const allocFill = await alloc.evaluate((el) => getComputedStyle(el).backgroundColor);
  const idleBorder = await idle.evaluate((el) => getComputedStyle(el).borderTopColor);
  expect(allocFill).toBe(idleBorder);
  // Not the default's green, in light or in dark.
  for (const green of ['var(--color-green-600)', 'var(--color-green-500)']) {
    expect(allocFill).not.toBe(await colorOf(page, green));
  }
});

// Settings, Node map.
async function openStyleSection(page: Page) {
  await openSettings(page, 'node-map');
  const section = page.getByRole('region', { name: 'Node map style' });
  await expect(section).toBeVisible();
  return section;
}

// Opens a state's picker and picks one option of one of its groups, the popover stays open.
async function pickLook(section: Locator, state: string, group: string, option: string) {
  await section.getByRole('button', { name: new RegExp(`^${state}\\b`) }).click();
  await section
    .page()
    .getByRole('radiogroup', { name: group })
    .getByRole('radio', { name: option })
    .click();
}

test('an admin gives Mixed another look, saves, and the Slurm map shows it', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  // Discard shows only while there is something to drop: "Unsaved changes" is also on the tab.
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);

  await page.goto('/slurm');
  const mixed = page.getByRole('button', { name: /, Mixed/ }).first();
  await expect(mixed).toBeVisible();
  expect(await isRound(mixed.locator('span').first())).toBe(true);
});

test('two identical states: Save says why and leaves the style unsaved', async ({ page }) => {
  const section = await openStyleSection(page);
  // Mixed and Allocated are both green: the fill alone tells them apart.
  await pickLook(section, 'Mixed', 'Fill', 'Solid');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Save changes' })).toHaveAccessibleDescription(
    'Two node map states look the same: change one of them to save.'
  );
  await expect(section.getByRole('status')).toContainText('Mixed and Allocated look the same');

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();
  await expect(page.getByText('Configuration saved')).toHaveCount(0);
});

test('with a dirty draft, the last row of the preview table is not covered', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();

  // The last row at the bottom of the screen: nothing sits over it.
  const row = page.getByRole('table', { name: 'Sample Hosts rows' }).getByRole('row').last();
  await row.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await expect(async () => {
    const covered = await row.evaluate((el) => {
      const box = el.getBoundingClientRect();
      const top = document.elementFromPoint(box.left + box.width / 2, box.bottom - 2);
      return top === null || !el.contains(top);
    });
    expect(covered).toBe(false);
  }).toPass();
});

for (const width of [1920, 390]) {
  test.describe(`the save bar at ${width} px`, () => {
    test.use({ viewport: { width, height: width === 390 ? 844 : 1080 } });

    const bar = (page: Page) => page.getByRole('region', { name: 'Unsaved changes' });
    const color = (page: Page) =>
      page.getByRole('radiogroup', { name: 'Color of a host out of production' });

    test('shows on the screen with a change at the bottom of Pages, and covers none of it', async ({
      page,
    }) => {
      await openSettings(page, 'pages');
      await expect(page.getByRole('button', { name: 'Save changes' })).toHaveCount(0);
      await color(page).evaluate((el) => el.scrollIntoView({ block: 'end' }));
      await color(page).getByText('Always amber').click();
      await expect(bar(page)).toBeInViewport({ ratio: 1 });
      await expect(bar(page)).toContainText('1 change not saved, on Pages');
      await expect(async () => {
        const [choice, over] = await boxes(page, color(page), bar(page));
        expect(choice.y + choice.height).toBeLessThanOrEqual(over.y);
      }).toPass();

      // At the end of the page, it is under the last card.
      const card = page.getByRole('region', { name: 'Host page' });
      await bar(page).evaluate((el) => {
        for (let p = el.parentElement; p; p = p.parentElement) p.scrollTop = p.scrollHeight;
      });
      await expect(async () => {
        const [last, over] = await boxes(page, card, bar(page));
        expect(last.y + last.height).toBeLessThanOrEqual(over.y);
      }).toPass();
      expect(await axeViolations(page)).toEqual([]);

      await page.getByRole('button', { name: 'Save changes' }).click();
      await expect(bar(page)).toHaveCount(0);
    });

    test('never covers a control that Tab reaches', async ({ page }) => {
      await openSettings(page, 'pages');
      const first = page.getByRole('switch', { name: 'Red too when a whole rack is down' });
      await first.click();
      await expect(bar(page)).toBeVisible();
      await first.focus();
      let reached = 0;
      for (; reached < 60; reached++) {
        await page.keyboard.press('Tab');
        const at = await page.evaluate(() => {
          const el = document.activeElement!;
          const over = document.querySelector('[role="region"][aria-label="Unsaved changes"]')!;
          return {
            inBar: over.contains(el),
            name: el.getAttribute('aria-label') ?? el.textContent,
            bottom: el.getBoundingClientRect().bottom,
            top: over.getBoundingClientRect().top,
          };
        });
        if (at.inBar) break;
        expect(at.bottom, at.name ?? '').toBeLessThanOrEqual(at.top);
      }
      // The controls of five cards, then Discard.
      expect(reached).toBeGreaterThan(10);
      await expect(page.getByRole('button', { name: 'Discard' })).toBeFocused();
    });
  });
}

for (const [tab, width] of [
  ...[2560, 2000, 1920, 1366, 390].map((w) => ['pages', w] as const),
  ...[2560, 2400, 2100, 1366].map((w) => ['node-map', w] as const),
  // The same bar, in Profile.
  ...[2560, 1366, 390].map((w) => ['profile', w] as const),
]) {
  test(`the Director leaves Save and Discard in reach on ${tab} at ${width} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 844 });
    if (tab === 'profile') {
      await page.goto('/profile?tab=node-map');
      // The key does nothing before the page is there.
      await expect(page.getByRole('heading', { name: 'Profile', level: 1 })).toBeVisible();
    } else await openSettings(page, tab);
    await page.keyboard.press('Shift+D');
    const card = page.getByRole('region', { name: 'Director' });
    await expect(card).toBeVisible();
    // With a scenario, the pill has the button of the next step too, and comes nearer.
    if (tab === 'node-map') await card.getByRole('button', { name: 'GPU failure on g042' }).click();
    // On a phone the open card takes the whole width: there, its pill alone leaves the bar free.
    if (width === 390) await card.getByRole('button', { name: 'Collapse the Director' }).click();
    const first = {
      pages: page.getByRole('switch', { name: 'Red too when a whole rack is down' }),
      'node-map': page.getByRole('radio', { name: /^High contrast/ }),
      profile: page.getByRole('radio', { name: /^My own style/ }),
    }[tab];
    if (tab === 'profile') await chooseOwnStyle(page);
    else await first.click();
    // A trial click fails on a button that something covers.
    const bar = page.getByRole('region', { name: 'Unsaved changes' });
    const reachable = async () => {
      for (const name of ['Discard', 'Save changes'])
        await page.getByRole('button', { name }).click({ trial: true });
    };
    await reachable();
    // At the end of the page the whole last card is above the bar, which is in its own place.
    const last = page.getByRole('region', {
      name: tab === 'pages' ? 'Host page' : 'Node map style',
    });
    const toTheEnd = async () => {
      await bar.evaluate((el) => {
        for (let p = el.parentElement; p; p = p.parentElement) p.scrollTop = p.scrollHeight;
      });
      await expect(async () => {
        const [whole, over] = await boxes(page, last, bar);
        expect(whole.y + whole.height).toBeLessThanOrEqual(over.y);
      }).toPass();
    };
    await toTheEnd();
    await reachable();
    if (width !== 390) await card.getByRole('button', { name: 'Collapse the Director' }).click();
    const pill = page.getByRole('group', { name: 'Director controls' });
    for (const end of [false, true]) {
      if (end) await toTheEnd();
      else await first.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await expect(async () => {
        const [over, under] = await boxes(page, bar, pill);
        const above = over.y + over.height <= under.y;
        expect(above || over.x + over.width <= under.x).toBe(true);
      }).toPass();
      await reachable();
    }
  });
}

test('the bar that takes one more line stays under the control just changed', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page, 'data');
  await page.getByRole('textbox', { name: 'Power' }).fill('up');
  await page.getByRole('tab', { name: 'Pages' }).click();
  const bar = page.getByRole('region', { name: 'Unsaved changes' });
  const choice = page.getByRole('switch', { name: 'CPU and GPU tile' });
  const [{ height: before }] = await boxes(page, bar);
  // Just above the bar.
  await choice.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await choice.click();
  await expect(bar).toContainText('2 changes not saved, on Pages, Data & deployment');
  await expect(async () => {
    const [control, over] = await boxes(page, choice, bar);
    expect(over.height).toBeGreaterThan(before);
    expect(control.y + control.height).toBeLessThanOrEqual(over.y);
  }).toPass();
});

for (const width of [2560, 1920, 1366]) {
  test(`the preview of the node map is beside the states at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openSettings(page, 'node-map');
    const [card, picker, preview] = await boxes(
      page,
      page.getByRole('region', { name: 'Node map style' }),
      page.getByRole('button', { name: /^Idle/ }),
      page.getByRole('region', { name: 'Preview' })
    );
    expect(preview.x).toBeGreaterThan(picker.x + picker.width);
    expect(preview.y).toBeLessThan(picker.y + picker.height);
    expect(card.width).toBeLessThanOrEqual(1400);
    // The other tabs keep the width of a text.
    await page.getByRole('tab', { name: 'Pages' }).click();
    const [usual] = await boxes(page, page.getByRole('region', { name: 'Cluster map' }));
    expect(usual.width).toBeLessThanOrEqual(960);
  });
}

test('leaving Settings with an unsaved style asks first', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Alerts' }).first().click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page).toHaveURL(/\/settings/);
  // Discard shows only while there is something to drop: "Unsaved changes" is also on the tab.
  await expect(page.getByRole('button', { name: 'Discard' })).toBeVisible();
});

test('a role switch with an unsaved style asks first', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Operator:/ }).click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(page).toHaveURL(/\/profile/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test('the node map style section does not scroll sideways at 390 px with a picker open', async ({
    page,
  }) => {
    const section = await openStyleSection(page);
    await section.getByRole('button', { name: /^Mixed\b/ }).click();
    const fill = page.getByRole('radiogroup', { name: 'Fill' });
    await expect(fill).toBeVisible();
    await expectNoSidewaysScroll(section, page.getByRole('dialog').filter({ has: fill }));
  });

  test('Reset a layer keeps the focus on the layer menu', async ({ page }) => {
    const section = await openStyleSection(page);
    await pickLook(section, 'Mixed', 'Shape', 'Circle');
    await page.keyboard.press('Escape');
    await section.getByRole('button', { name: 'Reset Slurm to the preset' }).click();
    await expect(section.getByRole('combobox', { name: 'Layer' })).toBeFocused();
  });

  test('the layer menu names the layer that has a warning', async ({ page }) => {
    const section = await openStyleSection(page);
    const menu = section.getByRole('combobox', { name: 'Layer' });
    // As wide as the presets above it.
    const presets = section.getByRole('radiogroup', { name: 'Preset' });
    const [box, above] = await boxes(page, menu, presets);
    expect(Math.abs(box.width - above.width)).toBeLessThanOrEqual(1);
    await expect(menu.getByRole('option', { name: /warning/ })).toHaveCount(0);
    await pickLook(section, 'Mixed', 'Fill', 'Solid');
    await page.keyboard.press('Escape');
    await expect(menu.getByRole('option', { name: /warning/ })).toHaveText(['Slurm (warning)']);
  });
});

test("Download config.json holds the style's edits", async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('tab', { name: 'Data & deployment' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download config.json' }).click();
  const file = JSON.parse(await (await downloading).createReadStream().then(readAll)) as {
    nodeMapStyle: { preset: string; states: Record<string, unknown> };
  };
  expect(file.nodeMapStyle).toEqual({
    preset: 'bluebanquise',
    states: { slurm: { mix: { intent: 'success', fill: 'half', shape: 'circle' } } },
  });
});

async function readAll(stream: NodeJS.ReadableStream) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}
