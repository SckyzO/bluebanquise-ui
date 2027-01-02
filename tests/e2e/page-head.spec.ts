import { expect, test, type Page } from '@playwright/test';
import { boxes, switchRole } from './helpers';

// Every page has one head and one set of spaces (src/components/PageHead.tsx and PageFrame.tsx).

// The Overview and a host's keep 20 px under their head and between their rows, to be seen whole.
// `controls` are those of the head, in order, and `filled` says that the last is filled.
const PAGES: { url: string; under?: number; controls?: string[]; filled?: boolean }[] = [
  { url: '/', under: 20 },
  { url: '/operations', controls: ['Plan a maintenance', 'Add a note'], filled: true },
  { url: '/hosts', controls: ['Saved', 'Save filter'] },
  {
    url: '/hosts?tab=groups',
    controls: ['Saved', 'Save filter', 'Add a probe'],
    filled: true,
  },
  {
    url: '/hosts/c330',
    under: 20,
    controls: ['Time range', 'Pause', 'Power', 'Actions', 'Probe now'],
    filled: true,
  },
  { url: '/hosts/c330/metrics' },
  { url: '/slurm' },
  { url: '/alerts' },
  { url: '/alerts?tab=rules' },
  {
    url: '/logs',
    controls: ['Time range', 'Pause', 'Saved', 'Save filter', 'Open in Explore'],
  },
  { url: '/profile' },
  { url: '/settings' },
];

/** The head of the page, read in one frame: its controls in order, and the space under it. */
const headOf = (page: Page) =>
  page.getByRole('heading', { level: 1 }).evaluate((h1) => {
    let head: Element = h1;
    // The head is the first thing of the frame, the column whose gap is the space of the page.
    while (!['20px', '24px'].includes(getComputedStyle(head.parentElement!).rowGap)) {
      head = head.parentElement!;
    }
    const title = h1.closest('.min-w-0')!;
    const shown = [...head.querySelectorAll('button, select, a[href], [role="radiogroup"]')]
      // Not the count of the news beside the title, nor the line of the state of a host.
      .filter((el) => !title.contains(el) && el.closest('.basis-full') === null)
      .filter((el) => el.parentElement!.closest('[role="radiogroup"]') === null)
      .filter((el) => el.getClientRects().length > 0);
    return {
      controls: shown.map((el) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        const name = el.getAttribute('aria-label') ?? el.textContent.trim();
        return {
          name,
          text: el.textContent.trim(),
          x,
          y,
          width,
          height,
          filled: el.classList.contains('bg-brand-500'),
        };
      }),
      under:
        head.nextElementSibling!.getBoundingClientRect().top - head.getBoundingClientRect().bottom,
    };
  });

for (const width of [1440, 390]) {
  for (const { url, under = 24, controls, filled = false } of PAGES) {
    test(`at ${width} px the head of ${url} is that of every page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      if (url === '/settings') await switchRole(page, 'Admin');
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const namesOf = (head: Awaited<ReturnType<typeof headOf>>) =>
        head.controls.map((c) => c.name.replace(/, \d+ to handle$/, ''));
      // Some wait for what the page reads first.
      if (controls) await expect.poll(async () => namesOf(await headOf(page))).toEqual(controls);
      const head = await headOf(page);
      // On a phone the Overview has its rows closer, in a head of its own.
      expect(Math.round(head.under)).toBe(under);
      for (const [i, c] of head.controls.entries()) {
        expect(c.height, c.name).toBe(36);
        const next = head.controls[i + 1];
        // On one line when they share some of their height, whatever it is.
        if (next === undefined || next.y >= c.y + c.height) continue;
        // The state of the services is a word, further from the buttons.
        const gap = Math.round(next.x - (c.x + c.width));
        if (!/^\d+ services?|^All services/.test(c.name)) expect(gap, c.name).toBe(8);
      }
      if (controls) expect(head.controls.at(-1)!.filled).toBe(filled);
      // No other is filled.
      expect(head.controls.slice(0, -1).filter((c) => c.filled)).toEqual([]);
      // On a phone Pause is its icon alone.
      const pause = head.controls.find((c) => c.name === 'Pause');
      if (pause && width === 390) expect([pause.text, pause.width]).toEqual(['', 36]);
    });
  }
}

test('there are 20 px under the tabs, and 24 between two cards, or 20 on the Overview of a host', async ({
  page,
}) => {
  await page.setViewportSize({ width: 2560, height: 1440 });
  const under = async (a: ReturnType<Page['locator']>, b: ReturnType<Page['locator']>) => {
    await expect(b).toBeVisible();
    const [above, below] = await boxes(page, a, b);
    return Math.round(below.y - (above.y + above.height));
  };
  const card = (name: string) =>
    page
      .getByRole('heading', { level: 2, name, exact: true })
      .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " rounded-2xl ")][1]');

  await page.goto('/hosts/c001');
  const links = page.getByRole('navigation', { name: 'Host sections' });
  expect(await under(links, page.locator('[data-host-section]'))).toBe(20);
  expect(await under(card('Probes'), card('Jobs'))).toBe(20);

  await page.goto('/hosts/c330/probes');
  expect(await under(links, page.locator('[data-host-section]'))).toBe(20);

  await page.goto('/profile?tab=preferences');
  const tabs = page.getByRole('tablist');
  const cards = page.getByRole('tabpanel').locator('section');
  expect(await under(tabs, cards.first())).toBe(20);
  expect(await under(cards.nth(0), cards.nth(1))).toBe(24);

  // The filters are closer to the list they filter.
  await page.goto('/alerts');
  const list = page.getByRole('tabpanel').locator('.grid').first();
  expect(await under(list.locator('xpath=preceding-sibling::*[1]'), list)).toBe(16);
});

// The three that 24 px made scroll, by 6 to 19 px.
for (const [name, width, height] of [
  ['c001', 1920, 1080],
  ['c301', 1920, 1080],
  ['c212', 2560, 1440],
] as const) {
  test(`the Overview of ${name} is whole at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto(`/hosts/${name}`);
    await expect(page.getByRole('heading', { level: 2, name: 'Identity' })).toBeVisible();
    await expect(page.getByText('Drift', { exact: true })).toBeVisible();
    const over = () =>
      page.getByRole('main').evaluate((main) => main.scrollHeight - main.clientHeight);
    await expect.poll(over).toBe(0);
  });
}

test('on a narrow phone the services and the buttons of the Overview share one line', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '6 services OK' })).toBeVisible();
  const { controls } = await headOf(page);
  expect(controls.map((c) => c.name)).toEqual(['6 services OK', 'Add', 'Display']);
  expect(new Set(controls.map((c) => c.y)).size).toBe(1);
});
