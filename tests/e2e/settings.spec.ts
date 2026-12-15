import { expect, test, type Locator, type Page } from '@playwright/test';

test("an admin's Grafana link reaches the Open in Grafana toast", async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  // The role lives in memory and is operator on every load: switch from the user menu.
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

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
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  // Nothing is applied until Save.
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  const brand = page.getByRole('link', { name: /^B BlueBanquise/ });
  await expect(brand).not.toContainText('orion');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(brand).toContainText('orion');
});

test('Enter in a field saves, says so, and the focus stays on the field', async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  const name = page.getByRole('textbox', { name: 'Cluster name' });
  await name.fill('orion');
  await name.press('Enter');
  await expect(page.getByText('Configuration saved')).toBeVisible();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);
  await expect(name).toBeFocused();
});

test('Keep editing after the palette gives the focus back to the field that had it', async ({
  page,
}) => {
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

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
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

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

test('a field focused under the sticky footer scrolls clear of it', async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  // The footer: the box that holds the row of Discard and Save, and the unsaved indicator.
  const footer = page.getByRole('button', { name: 'Discard' }).locator('xpath=../..');
  await expect(footer).toBeVisible();
  // The control is on screen, at the bottom edge, under the bar: focusing it must lift it clear.
  // A field and a button: Cosmos keeps room under the bar for both.
  for (const control of [
    page.getByRole('textbox', { name: 'Loki API' }),
    page.getByRole('button', { name: 'Back to the deployed config' }),
  ]) {
    await control.evaluate((el) => {
      let box = el.parentElement;
      while (box && !/(auto|scroll)/.test(getComputedStyle(box).overflowY)) box = box.parentElement;
      box?.scrollBy(0, el.getBoundingClientRect().top - (window.innerHeight - 40));
    });
    await control.focus();
    await expect(async () => {
      const at = await control.boundingBox();
      const bar = await footer.boundingBox();
      expect(at!.y + at!.height).toBeLessThanOrEqual(bar!.y);
    }).toPass();
  }
});

test('leaving Settings with unsaved changes asks first', async ({ page }) => {
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();

  await page.getByRole('textbox', { name: 'Cluster name' }).fill('orion');
  await page.getByRole('tab', { name: 'Preferences' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page.getByRole('textbox', { name: 'Cluster name' })).toHaveValue('orion');
  await page.getByRole('tab', { name: 'Preferences' }).click();
  await ask.getByRole('button', { name: 'Discard' }).click();
  await expect(page.getByRole('heading', { name: 'Time', level: 2 })).toBeVisible();
});

test('a role switch with unsaved changes asks, and the focus returns to the user menu', async ({
  page,
}) => {
  await page.goto('/settings?tab=configuration');
  const trigger = page.getByRole('button', { name: 'jdoe' });
  await trigger.click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();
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
  await expect(page.getByText('Only an admin can change the configuration')).toBeVisible();
  await expect(trigger).toBeFocused();
});

test('Open Customize opens the drawer, and the section list jumps to a section', async ({
  page,
}) => {
  await page.goto('/settings');
  await page
    .getByRole('navigation', { name: 'Sections' })
    .getByRole('button', { name: 'Appearance' })
    .click();
  await expect(page.getByRole('heading', { name: 'Appearance' })).toBeInViewport();
  await page.getByRole('button', { name: 'Open Customize' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('Accent color')).toBeVisible();
});

// The runner reaches the dev server over plain HTTP on a container host name, which is not a secure
// context, and notifications exist only in one. Chromium counts `localhost` as secure, so the page
// is opened there, and the name is mapped to the dev server's container.
const server = new URL(process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost');
test.use({
  baseURL: `http://localhost:${server.port}`,
  launchOptions: { args: [`--host-resolver-rules=MAP localhost ${server.hostname}`] },
});

test('the rack losing power gives one notification, named after the rack, in a hidden tab', async ({
  page,
  context,
}) => {
  // The burst window is 10 s of real time, after the step.
  test.setTimeout(60_000);
  await context.grantPermissions(['notifications'], { origin: `http://localhost:${server.port}` });
  await page.addInitScript(() => {
    const made: string[] = [];
    (window as unknown as { __notified: string[] }).__notified = made;
    const Real = window.Notification;
    // The Proxy answers 'granted': the permission prompt and the system's display of the
    // notification are not exercised here, only the `new Notification` call. Settings.test.tsx
    // covers `requestPermission`.
    // A Proxy rather than a subclass, which would break the static `permission`. Headless Chromium
    // reads that as 'denied' even once granted (`permissions.query` says granted), so it is
    // answered here.
    window.Notification = new Proxy(Real, {
      construct(target, args: [string, NotificationOptions?]) {
        made.push(args[0]);
        return Reflect.construct(target, args);
      },
      get: (target, key) =>
        key === 'permission' ? 'granted' : (Reflect.get(target, key, target) as unknown),
    });
    Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });
  });

  await page.goto('/settings');
  await page.getByRole('switch', { name: /^Browser notifications/ }).click();
  await expect(page.getByRole('switch', { name: /^Browser notifications/ })).toBeChecked();

  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'Rack r05 power loss' }).click();
  // Only the first step: "Rack r05 (c[129-160]) loses power".
  const steps = page.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  await page.getByRole('button', { name: /^(Start|Next step)$/ }).click();
  await expect(steps.nth(0)).toHaveAttribute('aria-current', 'step');

  // 32 alerts of one rack: one notification, whose title is exactly this.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __notified: string[] }).__notified), {
      timeout: 20_000,
    })
    .toEqual(['32 alerts on rack r05']);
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
  // Not the default's violet.
  expect(allocFill).not.toBe(await colorOf(page, 'var(--color-category-violet)'));
});

// A viewer or an operator can do this: the section reads no role.
async function chooseOwnStyle(page: Page) {
  await page.getByText('My own style', { exact: true }).click();
}

test('a personal style shows after a reload, and a fresh browser context still has the site style', async ({
  page,
  browser,
}) => {
  await page.goto('/settings');
  await chooseOwnStyle(page);
  await page
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: /Shapes only/ })
    .click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByText('Unsaved changes', { exact: true })).toHaveCount(0);

  await page.reload();
  await expect(page.getByRole('radio', { name: /^My own style/ })).toBeChecked();
  await expect(
    page.getByRole('radiogroup', { name: 'Preset' }).getByRole('radio', { name: /Shapes only/ })
  ).toBeChecked();

  // Another browser has its own storage: the site style, with no own style.
  const fresh = await browser.newContext();
  try {
    const other = await fresh.newPage();
    await other.goto('/settings');
    await expect(other.getByRole('radio', { name: /^Site style/ })).toBeChecked();
    await expect(other.getByRole('radiogroup', { name: 'Preset' })).toHaveCount(0);
  } finally {
    await fresh.close();
  }
});

test('leaving Settings with an unsaved own style asks first', async ({ page }) => {
  await page.goto('/settings');
  await chooseOwnStyle(page);
  await page
    .getByRole('radiogroup', { name: 'Preset' })
    .getByRole('radio', { name: /High contrast/ })
    .click();
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Alerts' }).first().click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(page).toHaveURL(/\/settings/);
  await expect(page.getByText('Unsaved changes', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Alerts' }).first().click();
  await page
    .getByRole('alertdialog', { name: 'Discard unsaved changes?' })
    .getByRole('button', { name: 'Discard' })
    .click();
  await expect(page).toHaveURL(/\/alerts/);
});

test('the own style editor at 390 px, picker open, has no sideways scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings');
  await chooseOwnStyle(page);
  await page.getByRole('radio', { name: /^Slurm/ }).click();
  await page.getByRole('button', { name: /^Mixed\b/ }).click();
  await expect(page.getByRole('radiogroup', { name: 'Fill' })).toBeVisible();
  const wide = await page.evaluate(() => {
    const out: string[] = [];
    const root = document.documentElement;
    if (root.scrollWidth > 390) out.push(`html (${root.scrollWidth})`);
    for (let el = document.querySelector('main'); el; el = el.parentElement) {
      if (el.scrollWidth > 390) out.push(`${el.tagName.toLowerCase()} (${el.scrollWidth})`);
    }
    return out;
  });
  expect(wide).toEqual([]);
});

// Settings, Configuration, Node map style.
async function openStyleSection(page: Page) {
  await page.goto('/settings?tab=configuration');
  await page.getByRole('button', { name: 'jdoe' }).click();
  await page.getByRole('menuitem', { name: /^Admin:/ }).click();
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
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Unsaved changes')).toHaveCount(0);

  await page.goto('/slurm');
  const mixed = page.getByRole('button', { name: /, Mixed/ }).first();
  await expect(mixed).toBeVisible();
  expect(await isRound(mixed.locator('span').first())).toBe(true);
});

test('two identical states disable Save', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Fill', 'Solid');
  await page
    .getByRole('radiogroup', { name: 'Color' })
    .getByRole('radio', { name: /^Violet/ })
    .click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(section.getByRole('status')).toContainText('Mixed and Allocated look the same');
});

test('leaving Settings with an unsaved style asks first', async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await page.getByRole('tab', { name: 'Preferences' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Discard unsaved changes?' });
  await expect(ask).toBeVisible();
  await ask.getByRole('button', { name: 'Keep editing' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByText('Unsaved changes')).toBeVisible();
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
  await expect(page.getByText('Only an admin can change the configuration')).toBeVisible();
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
    // The app scrolls inside the shell, not the document: every ancestor of the section that holds
    // more than the screen, and the open panel, are measured.
    const wide = await section.evaluate((el) => {
      const out: string[] = [];
      for (let e: Element | null = el; e; e = e.parentElement) {
        if (e.scrollWidth > e.clientWidth + 1) {
          out.push(`${e.tagName.toLowerCase()} ${e.scrollWidth} > ${e.clientWidth}`);
        }
      }
      // And no box of the section ends past the screen. A table scrolls sideways on its own, in its
      // own box (as phone.spec.ts allows), with all it holds.
      for (const box of el.querySelectorAll('*')) {
        if (box.closest('table') !== null) continue;
        const r = box.getBoundingClientRect();
        if (r.width > 1 && r.right > window.innerWidth + 0.5) {
          out.push(`${box.tagName.toLowerCase()} ends at ${Math.round(r.right)}`);
        }
      }
      return out.slice(0, 8);
    });
    expect(wide).toEqual([]);
    const panel = await page.getByRole('dialog').filter({ has: fill }).boundingBox();
    expect(panel).not.toBeNull();
    expect(panel!.x).toBeGreaterThanOrEqual(0);
    expect(panel!.x + panel!.width).toBeLessThanOrEqual(390);
  });

  test('Reset a layer keeps the focus on the layer menu', async ({ page }) => {
    const section = await openStyleSection(page);
    await pickLook(section, 'Mixed', 'Shape', 'Circle');
    await page.keyboard.press('Escape');
    await section.getByRole('button', { name: 'Reset Slurm to the preset' }).click();
    await expect(section.getByRole('combobox', { name: 'Layer menu' })).toBeFocused();
  });
});

test("Download config.json holds the style's edits", async ({ page }) => {
  const section = await openStyleSection(page);
  await pickLook(section, 'Mixed', 'Shape', 'Circle');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Save' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download config.json' }).click();
  const file = JSON.parse(await (await downloading).createReadStream().then(readAll)) as {
    nodeMapStyle: { preset: string; states: Record<string, unknown> };
  };
  expect(file.nodeMapStyle).toEqual({
    preset: 'bluebanquise',
    states: { slurm: { mix: { intent: 'teal', fill: 'half', shape: 'circle' } } },
  });
});

async function readAll(stream: NodeJS.ReadableStream) {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));
  return Buffer.concat(chunks).toString('utf8');
}
