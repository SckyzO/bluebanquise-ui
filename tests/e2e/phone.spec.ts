import { expect, test, type Locator, type Page } from '@playwright/test';
import { boxes, openNews, openSettings, scrollWidths, switchRole } from './helpers';

// Every page at 390 px (an iPhone 14), as operator then as admin: nothing scrolls sideways, nothing
// in `main` ends past the screen, and a full-page screenshot goes to test-results/phone/.
const WIDTH = 390;

test.use({ viewport: { width: WIDTH, height: 844 } });

/**
 * What does not fit inside `roots` at 390 px, as "tag.class (why)": a box that ends past the root's
 * edge or the screen's, and a box that clips or scrolls its own content (any overflow but visible)
 * with more inside than it shows. A box with `text-overflow: ellipsis` cuts a long name on
 * purpose. Five kinds of box may scroll sideways on their own, with all they hold: the one a
 * DataTable puts around its table (the parent of a `table`), the strip Cosmos puts around a tab
 * list (the parent of a `tablist`, when it scrolls), the same strip in the host page's row of
 * section links (in the `nav` named Host sections, when it scrolls), a log viewer (`role="log"`) and a code block
 * (`pre`). Everything else must hold its content.
 */
async function misfits(page: Page, roots: string): Promise<string[]> {
  return page.evaluate(
    ({ width, roots }) => {
      const isScroller = (el: Element) =>
        el.matches('[role="log"], pre') ||
        el.querySelector(':scope > table') !== null ||
        (el.querySelector(':scope > [role="tablist"]') !== null &&
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowX)) ||
        (el.matches('nav[aria-label="Host sections"] > div') &&
          ['auto', 'scroll'].includes(getComputedStyle(el).overflowX));
      const inScroller = (el: Element) => {
        for (let p = el.parentElement; p; p = p.parentElement) if (isScroller(p)) return true;
        return false;
      };
      const out: string[] = [];
      for (const root of document.querySelectorAll(roots)) {
        const edge = Math.min(root.getBoundingClientRect().right, width) + 0.5;
        for (const el of [root, ...root.querySelectorAll('*')]) {
          if (inScroller(el)) continue;
          const r = el.getBoundingClientRect();
          // Zero-size boxes and the 1 px clipped ones of screen-reader text show nothing.
          if (r.width <= 1 && r.height <= 1) continue;
          const name = `${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)}`;
          if (r.right > edge) out.push(`${name} ends at ${Math.round(r.right)}`);
          const s = getComputedStyle(el);
          if (
            !isScroller(el) &&
            s.overflowX !== 'visible' &&
            s.textOverflow !== 'ellipsis' &&
            el.scrollWidth > el.clientWidth + 1
          )
            out.push(`${name} holds ${el.scrollWidth} in ${el.clientWidth}`);
        }
      }
      return out.slice(0, 8);
    },
    { width: WIDTH, roots }
  );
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

async function shoot(page: Page, role: string, name: string) {
  await growToContent(page);
  await page.screenshot({
    path: `test-results/phone/${role.toLowerCase()}-${name}.png`,
    fullPage: true,
  });
}

type Visit = {
  name: string;
  ready: (page: Page) => Promise<void>;
  open?: (page: Page) => Promise<void>;
  /** For the admin only: a page the operator cannot reach. */
  adminOnly?: boolean;
} & (
  | { url: string; go?: never }
  // Reaches the page in the app, as the admin, where a load would reset the role.
  | { go: (page: Page) => Promise<void>; url?: never }
);

const heading = (name: string) => async (page: Page) => {
  await expect(page.getByRole('heading', { name, level: 1 })).toBeVisible();
};

const visits: Visit[] = [
  { name: 'overview', url: '/', ready: heading('Overview') },
  {
    name: 'overview-news',
    url: '/',
    ready: heading('Overview'),
    open: async (page) => void (await openNews(page)),
  },
  { name: 'hosts', url: '/hosts', ready: heading('Hosts') },
  { name: 'hosts-node-set', url: '/hosts?nodes=c[001-004]', ready: heading('Hosts') },
  {
    name: 'hosts-groups',
    url: '/hosts?tab=groups',
    ready: async (page) => {
      // The cards, which take the place of the table.
      await expect(page.getByRole('list', { name: 'Groups' }).getByText('rack_g03')).toBeVisible();
    },
  },
  {
    name: 'hosts-group',
    url: '/hosts?group=rack_g03',
    ready: async (page) => {
      await expect(page.getByText('16 of 488 hosts')).toBeVisible();
    },
  },
  { name: 'host', url: '/hosts/c017', ready: heading('c017') },
  { name: 'host-logs', url: '/hosts/c017/logs', ready: heading('c017') },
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
    name: 'alert-rules',
    url: '/alerts?tab=rules',
    ready: async (page) => {
      // Exact: the link to its alerts has the name too.
      const rules = page.getByRole('list', { name: 'Rules' });
      await expect(rules.getByText('NodeDown', { exact: true })).toBeVisible();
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
  ...(['general', 'pages', 'node-map', 'operations', 'data'] as const).map((tab): Visit => ({
    name: `settings-${tab}`,
    go: (page) => openSettings(page, tab),
    ready: heading('Settings'),
    adminOnly: true,
  })),
  { name: 'profile-account', url: '/profile?tab=account', ready: heading('Profile') },
  { name: 'profile-appearance', url: '/profile?tab=appearance', ready: heading('Profile') },
  { name: 'profile-preferences', url: '/profile?tab=preferences', ready: heading('Profile') },
  { name: 'profile-node-map', url: '/profile?tab=node-map', ready: heading('Profile') },
  { name: 'profile-saved-filters', url: '/profile?tab=saved-filters', ready: heading('Profile') },
  { name: 'profile-browser-data', url: '/profile?tab=browser-data', ready: heading('Profile') },
];

for (const role of ['Operator', 'Admin'] as const) {
  for (const visit of visits) {
    if (visit.adminOnly && role !== 'Admin') continue;
    test(`${visit.name} fits 390 px as ${role.toLowerCase()}`, async ({ page }) => {
      if (visit.go) {
        await visit.go(page);
        await visit.ready(page);
      } else {
        await page.goto(visit.url);
        await visit.ready(page);
        if (role === 'Admin') {
          await switchRole(page, role);
          await visit.ready(page);
        }
      }
      // A drawer covers the page: the page gets its own picture first.
      if (visit.open) await shoot(page, role, `${visit.name}-list`);
      await visit.open?.(page);
      expect(await scrollWidths(page, WIDTH)).toEqual([]);
      // The drawer slides in: measure it once it has stopped.
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              document
                .querySelector('[role="dialog"]:not([aria-hidden="true"])')
                ?.getBoundingClientRect().right ?? 0
          )
        )
        .toBeLessThanOrEqual(WIDTH + 0.5);
      expect(await misfits(page, 'main')).toEqual([]);
      expect(await misfits(page, '[role="dialog"]:not([aria-hidden="true"])')).toEqual([]);
      await shoot(page, role, visit.name);
    });
  }
}

test('the Overview has two tiles in a row at 390 px, then its list on cards', async ({ page }) => {
  await page.goto('/');
  const cells = page.locator('[data-tiles] > *');
  await expect(cells).toHaveCount(6);
  const tiles = await boxes(page, ...(await cells.all()));
  expect(tiles.map((b) => Math.round(b.y))).toEqual(
    [0, 0, 2, 2, 4, 4].map((i) => Math.round(tiles[i]!.y))
  );
  expect(new Set(tiles.map((b) => Math.round(b.y))).size).toBe(3);

  // Six at most: the others are behind the link under them.
  const rows = page.getByRole('list', { name: 'What needs someone' }).locator(':scope > li');
  await expect(rows).toHaveCount(6);
  for (const { height } of await boxes(page, ...(await rows.all()))) {
    expect(height).toBeGreaterThanOrEqual(64);
    expect(height).toBeLessThanOrEqual(70);
  }
  await expect(page.getByRole('link', { name: '4 more in Operations' })).toBeVisible();
});

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true });

  test('a tap on the word of the services opens their window inside the page at 390 px', async ({
    page,
  }) => {
    await page.goto('/');
    const word = page.getByRole('button', { name: '6 services OK' });
    await word.tap();
    const panel = page.getByRole('dialog', { name: 'Services' });
    const services = panel.getByRole('list', { name: 'Services', exact: true });
    await expect(services.getByRole('listitem')).toHaveCount(6);
    const onHost = panel.getByRole('list', { name: 'On mg1, by Supervision' });
    await expect(onHost.getByRole('listitem')).toHaveText([/^sshd/, /^httpd/, /^slurmctld/]);
    const marks = panel.getByRole('img', { name: 'Up for the last 24 hours' });
    await expect(marks).toHaveCount(3);
    // Under the name, as wide as the line.
    const [name, first] = await boxes(
      page,
      services.getByText('Supervision', { exact: true }),
      marks.first()
    );
    expect(first!.y).toBeGreaterThanOrEqual(name!.y + name!.height);
    expect(first!.width).toBeGreaterThan(250);
    const [box] = await boxes(page, panel);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(WIDTH);
    expect(await scrollWidths(page, WIDTH)).toEqual([]);
    await word.tap();
    await expect(panel).toBeHidden();
  });
});

// A card hides what is too wide for it, so the test above does not see it.
test('a long expression of the Rules tab wraps in its card at 390 px', async ({ page }) => {
  await page.goto('/alerts?tab=rules&q=HostInstanceFlapping');
  const rule = page.getByRole('list', { name: 'Rules' }).getByRole('listitem');
  await expect(rule).toHaveCount(1);
  const { width, cut, lines } = await rule.getByText(/^changes\(/).evaluate((text) => {
    const card = text.closest('li')!;
    const words = document.createRange();
    words.selectNodeContents(text);
    return {
      width: card.clientWidth,
      cut: card.scrollWidth > card.clientWidth,
      lines: words.getClientRects().length,
    };
  });
  expect(width).toBeLessThan(WIDTH);
  expect(cut).toBe(false);
  expect(lines).toBeGreaterThan(1);
});

test('the Probes badge stays on one line at 390 px', async ({ page }) => {
  await page.goto('/hosts/c017');
  const badge = page
    .getByRole('region', { name: 'Probes' })
    .getByText(/^\d+ of \d+ (failed|passed)$/);
  await expect(badge).toBeVisible();
  // One line of the badge is under 26 px high; two lines are over 40.
  const box = await badge.boundingBox();
  expect(box!.height).toBeLessThan(26);
});

test('the Cluster map layer control fits the card at 390 px', async ({ page }) => {
  await page.goto('/');
  // A phone gets a menu: the segmented control of a wide screen is cut at that width.
  const control = page.getByRole('combobox', { name: 'Map layer' });
  await expect(control).toBeVisible();
  await expect(page.getByRole('radiogroup', { name: 'Map layer' })).toHaveCount(0);
  const card = page.getByRole('region', { name: 'Cluster map' });
  const [c, k] = await boxes(page, control, card);
  expect(c.x + c.width).toBeLessThanOrEqual(k.x + k.width);
  await control.selectOption({ label: 'Alerts' });
  await expect(page.getByText('Firing alerts from Alertmanager, by host')).toBeVisible();
});

test('Profile is padded once at 390 px, its title where the title of Alerts is', async ({
  page,
}) => {
  // Alerts sits in the shell's padding only: a second container around Profile would pad it again.
  const titleX = async (url: string, name: string) => {
    await page.goto(url);
    const title = page.getByRole('heading', { name, level: 1 });
    await expect(title).toBeVisible();
    return (await title.boundingBox())!.x;
  };
  const alerts = await titleX('/alerts', 'Alerts');
  expect(await titleX('/profile', 'Profile')).toBe(alerts);
});

test('Settings is padded once at 390 px, its title where the title of Alerts is', async ({
  page,
}) => {
  await page.goto('/alerts');
  const alerts = (await page.getByRole('heading', { name: 'Alerts', level: 1 }).boundingBox())!.x;
  await openSettings(page, 'general');
  const title = page.getByRole('heading', { name: 'Settings', level: 1 });
  expect((await title.boundingBox())!.x).toBe(alerts);
});

// A rack without power fails every probe of its nodes, so the drain reason is one long word.
const RACK_REASON =
  'ssh,check_bmc,ssh_check_disk_smart,ssh_check_dmesg_errors,ssh_check_fs_usage,' +
  'ssh_check_ib_errors,ssh_check_mce_errors,ssh_check_ram_ecc_errors,ssh_check_services,drift';

/** Every line of the text of `text` lies between the left and right edges of `frame`. */
async function expectReadIn(text: Locator, frame: Locator) {
  await expect(text).toContainText(RACK_REASON);
  // One read for the frame and its text: a drawer that still slides would move between two.
  const { edges, lines } = await text.evaluate(
    (el, box) => {
      const out: { left: number; right: number }[] = [];
      const nodes = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let node = nodes.nextNode(); node !== null; node = nodes.nextNode()) {
        // Screen-reader text shows nothing.
        if (node.parentElement!.closest('.sr-only') !== null) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const { left, right } of range.getClientRects()) out.push({ left, right });
      }
      const { left, right } = box!.getBoundingClientRect();
      return { edges: { left, right }, lines: out };
    },
    await frame.elementHandle()
  );
  expect(Math.min(...lines.map((l) => l.left))).toBeGreaterThanOrEqual(edges.left - 0.5);
  expect(Math.max(...lines.map((l) => l.right))).toBeLessThanOrEqual(edges.right + 0.5);
}

/** Plays the first `count` steps of the rack scenario from c129's page, and stays on it. */
async function playRack(page: Page, count: number) {
  await page.goto('/hosts/c129?director=1');
  const director = page.getByRole('region', { name: 'Director' });
  await director.getByRole('button', { name: 'Rack r05 power loss' }).click();
  // The steps open their own views: stay on the host.
  const follow = director.getByRole('switch', { name: /^Follow/ });
  if (await follow.isChecked()) await follow.click();
  await expect(follow).not.toBeChecked();
  const steps = director.getByRole('list', { name: 'Steps' }).getByRole('listitem');
  for (let i = 0; i < count; i++) {
    await director.getByRole('button', { name: i === 0 ? 'Start' : 'Next step' }).click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
  }
  await director.getByRole('button', { name: 'Close' }).click();
}

test('a long drain reason wraps on the host page at 390 px', async ({ page }) => {
  await playRack(page, 2);

  const slurm = page.getByRole('group', { name: 'Slurm' });
  const inTile = slurm.getByText(/^By supervision /);
  const done = page
    .locator('[data-checklist-done] > div')
    .filter({ hasText: /^Done: Drained .* by supervision: / });
  await expectReadIn(inTile, slurm);
  await expectReadIn(done, done);
  expect(await scrollWidths(page, WIDTH)).toEqual([]);
  expect(await misfits(page, 'main')).toEqual([]);
  await shoot(page, 'Operator', 'host-c129-rack');

  await page.setViewportSize({ width: WIDTH, height: 844 });
  await page
    .getByRole('navigation', { name: 'Host sections' })
    .getByRole('link', { name: /^Journal/ })
    .click();
  await expect(page.getByRole('list', { name: 'Journal of c129' })).toBeVisible();
  await expectReadIn(inTile, slurm);
  expect(await scrollWidths(page, WIDTH)).toEqual([]);
  expect(await misfits(page, 'main')).toEqual([]);
  await shoot(page, 'Operator', 'host-c129-rack-journal');
});

test('a long drain reason is cut in the items of Operations at 390 px, and whole in the panel', async ({
  page,
}) => {
  // Power is back and the rack is probed. c129 is acknowledged and not resumed: what is left of it
  // is its state in Slurm, with the reason Supervision drained it for.
  await playRack(page, 4);
  const supervision = page.getByRole('group', { name: 'Supervision' });
  await expect(supervision.getByText(/^Error latched/)).toBeVisible();
  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: /^Acknowledge error…/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(/^Reason/).fill('breaker reset');
  await dialog.getByRole('button', { name: /^Acknowledge/ }).click();
  await expect(supervision.getByText('OK', { exact: true })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // In the app: a load would start a new cluster.
  await page.getByRole('button', { name: 'Open navigation' }).click();
  await page.locator('a[href="/operations"]').first().click();
  await expect(page.getByRole('heading', { name: 'Operations', level: 1 })).toBeVisible();
  // The cards of a phone; the table is in the page too, hidden.
  const items = page.getByRole('list', { name: 'Items' });
  const title = /^Slurm: (down|drained), ssh,check_bmc,/;
  const cut = items.getByText(title);
  await expect(cut).toBeVisible();
  expect(await cut.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  expect(await scrollWidths(page, WIDTH)).toEqual([]);
  expect(await misfits(page, 'main')).toEqual([]);
  await shoot(page, 'Operator', 'operations-rack');
  await cut.click();
  const panel = page.getByRole('dialog');
  await expectReadIn(panel.getByRole('heading', { name: title }), panel);
});

/** Goes to `url` in the app: a load would start a new cluster. */
async function navigate(page: Page, url: string) {
  await page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, url);
}

test('a long drain reason wraps in the panel of an issue at 390 px', async ({ page }) => {
  // Two nodes drained for one reason, further apart than the storm window: two items, and the panel
  // of one names the other with the whole reason.
  await page.clock.install();
  await page.goto('/hosts/c001');
  for (const host of ['c001', 'c002']) {
    if (host === 'c002') {
      await page.clock.fastForward('10:00');
      await navigate(page, '/hosts/c002');
    }
    await expect(page.getByRole('heading', { name: host, level: 1 })).toBeVisible();
    await page.getByRole('button', { name: /^Actions/ }).click();
    await page.getByRole('menuitem', { name: /^Drain…/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel(/^Reason/).fill(RACK_REASON);
    await dialog.getByRole('button', { name: /^Drain/ }).click();
    // The dialog then follows the job.
    await expect(page.getByRole('dialog', { name: `Drain ${host}: 1 of 1 done` })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('group', { name: 'Slurm' })).toContainText(RACK_REASON);
  }

  await navigate(page, '/operations?issue=c001');
  const panel = page.locator('[role="dialog"]:not([aria-hidden="true"])');
  const fact = panel.getByRole('listitem').filter({ hasText: /also on c002/ });
  await expect(fact).toBeVisible();
  // The drawer slides in: measure it once it has stopped.
  await expect
    .poll(async () => {
      const box = await panel.boundingBox();
      return box!.x + box!.width;
    })
    .toBeLessThanOrEqual(WIDTH + 0.5);
  await expectReadIn(fact, panel);
  // Nor does the panel's body, the box around the fact that scrolls, scroll sideways.
  const body = await fact.evaluate((el) => {
    let box = el.parentElement;
    while (box && !['auto', 'scroll'].includes(getComputedStyle(box).overflowY)) {
      box = box.parentElement;
    }
    return box && { holds: box.scrollWidth, shows: box.clientWidth };
  });
  expect(body).not.toBeNull();
  expect(body!.holds).toBeLessThanOrEqual(body!.shows);
  expect(await scrollWidths(page, WIDTH)).toEqual([]);
  await shoot(page, 'Operator', 'operations-panel-elsewhere');
});
