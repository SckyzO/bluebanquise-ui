import { expect, test, type Locator, type Page } from '@playwright/test';

// A table or a check list inside a card keeps no frame of its own: Cosmos draws one by default
// (`card`), which shows as a second rounded border under the card's header.

test.use({ viewport: { width: 1600, height: 1000 } });

// The frames between `inner` and the card holding it: every ancestor, `inner` included, below the
// card's root, the first one that holds the card's title, an h2.
async function framesInside(inner: Locator) {
  await expect(inner).toBeVisible();
  return inner.evaluate((el) => {
    const frames: string[] = [];
    let walked = 0;
    for (
      let n: HTMLElement | null = el as HTMLElement;
      n && n.querySelector('h2') === null;
      n = n.parentElement
    ) {
      walked++;
      const s = getComputedStyle(n);
      const border = ['Top', 'Right', 'Bottom', 'Left'].some(
        (side) => parseFloat(s.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0
      );
      const round = ['top-left', 'top-right', 'bottom-left', 'bottom-right'].some(
        (c) => parseFloat(s.getPropertyValue(`border-${c}-radius`)) > 0
      );
      if (border || round) frames.push(`${n.tagName}.${n.className}`);
    }
    // Walking no node would pass for "no frame": the element would already be the card's own.
    if (walked === 0) throw new Error('framesInside walked no node: it holds the card title');
    return frames;
  });
}

async function expectNoFrame(inner: Locator) {
  expect(await framesInside(inner)).toEqual([]);
}

const INSIDE_A_CARD: [string, string, (page: Page) => Locator][] = [
  ['Recent actions', '/', (p) => p.getByRole('table', { name: 'Recent actions' })],
  ['Slurm jobs', '/slurm', (p) => p.getByRole('table', { name: 'Running jobs' })],
  [
    'Out of production',
    '/slurm',
    (p) => p.getByRole('table', { name: 'Out of production in Slurm' }),
  ],
  ['Slurm actions', '/slurm', (p) => p.getByRole('table', { name: 'Slurm drains and resumes' })],
  ['Probes', '/hosts/c001/probes', (p) => p.getByRole('group', { name: 'Probes' })],
];

for (const [name, url, find] of INSIDE_A_CARD) {
  test(`no table or check list inside a card draws a frame of its own: ${name}`, async ({
    page,
  }) => {
    await page.goto(url);
    await expectNoFrame(find(page));
  });
}

test('no table or check list inside a card draws a frame of its own: Partitions', async ({
  page,
}) => {
  await page.goto('/slurm');
  await page.getByRole('radio', { name: 'Table' }).click();
  await expectNoFrame(page.getByRole('table', { name: 'Partitions by node state' }));
});

test('the Drift findings draw no frame of their own', async ({ page }) => {
  test.setTimeout(60_000);
  await page.goto('/hosts/g042');
  await expect(page.getByRole('heading', { name: 'g042', level: 1 })).toBeVisible();
  await page.keyboard.press('Shift+D');
  await page.getByRole('button', { name: 'GPU failure on g042' }).click();
  const next = page.getByRole('button', { name: /^(Start|Next step)$/ });
  // The steps follow their views: the probe that finds the drift brings the page back to g042's
  // Overview, where Identity says it, and its link opens the Inventory tab with the findings.
  const differs = page.getByRole('link', { name: /^Differs: / });
  // Identity starts folded: its toggle is opened on each step, before looking for the drift.
  const identity = page.getByRole('region', { name: 'Identity' }).getByRole('button', {
    name: /Toggle/,
  });
  // The Director's steps: out of production, the host's Back to production card has its own.
  const steps = page
    .getByRole('region', { name: 'Director' })
    .getByRole('list', { name: 'Steps' })
    .getByRole('listitem');
  // A click lands once the indicator is on its step: the next one waits for that.
  for (let i = 0; i < 12 && (await differs.count()) === 0; i++) {
    if (await next.isDisabled()) break;
    await next.click();
    await expect(steps.nth(i)).toHaveAttribute('aria-current', 'step');
    if (
      (await identity.count()) > 0 &&
      (await identity.getAttribute('aria-expanded')) === 'false'
    ) {
      // The Director's panel floats over the right column: the keyboard opens it, a click would land on the panel.
      await identity.focus();
      await page.keyboard.press('Enter');
    }
  }
  await differs.click();
  await expectNoFrame(page.getByRole('table', { name: 'Drift findings' }));
});

test('the Actions of a host draw no frame of their own', async ({ page }) => {
  // The host's Actions table is on the Journal tab; an action puts a job in it.
  await page.goto('/hosts/c001/journal');
  await page.getByRole('button', { name: /^Actions/ }).click();
  await page.getByRole('menuitem', { name: 'Drain…' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Reason').fill('disk swap');
  await dialog.getByRole('button', { name: 'Drain c001', exact: true }).click();
  // The dialog turns into its result, over the page: Close gives the page back.
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expectNoFrame(page.getByRole('table', { name: 'Actions on this host' }));
});

async function groupLabelCase(page: Page) {
  const label = page.getByText('fn_compute', { exact: true }).first();
  await expect(label).toBeVisible();
  return label.evaluate((el) => getComputedStyle(el).textTransform);
}

test('the maps write fn_compute as the inventory does', async ({ page }) => {
  await page.goto('/');
  expect(await groupLabelCase(page)).toBe('none');
  await page.goto('/slurm');
  expect(await groupLabelCase(page)).toBe('none');
});
