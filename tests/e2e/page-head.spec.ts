import { expect, test, type Page } from '@playwright/test';
import { boxes, switchRole } from './helpers';

// Every page has one head and one set of spaces (src/components/PageHead.tsx and PageFrame.tsx).

// The Overview keeps 20 px under its head and between its rows, to be whole at 2560x1440.
const PAGES: { url: string; under?: number }[] = [
  { url: '/', under: 20 },
  { url: '/operations' },
  { url: '/hosts' },
  { url: '/hosts?tab=groups' },
  { url: '/hosts/c330' },
  { url: '/hosts/c330/metrics' },
  { url: '/slurm' },
  { url: '/alerts' },
  { url: '/alerts?tab=rules' },
  { url: '/logs' },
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
        return { name, x, y, width, height, filled: el.classList.contains('bg-brand-500') };
      }),
      under:
        head.nextElementSibling!.getBoundingClientRect().top - head.getBoundingClientRect().bottom,
    };
  });

for (const width of [1440, 390]) {
  for (const { url, under = 24 } of PAGES) {
    test(`at ${width} px the head of ${url} is that of every page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      if (url === '/settings') await switchRole(page, 'Admin');
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const head = await headOf(page);
      // On a phone the Overview has its rows closer, in a head of its own.
      expect(Math.round(head.under)).toBe(under);
      for (const [i, c] of head.controls.entries()) {
        expect(c.height, c.name).toBe(36);
        const next = head.controls[i + 1];
        if (next === undefined || next.y !== c.y) continue;
        // The state of the services is a word, further from the buttons.
        const gap = Math.round(next.x - (c.x + c.width));
        if (!/^\d+ services?|^All services/.test(c.name)) expect(gap, c.name).toBe(8);
      }
      // One filled button at most, and the last.
      const filled = head.controls.flatMap((c, i) => (c.filled ? [i] : []));
      expect(filled).toEqual(filled.length === 0 ? [] : [head.controls.length - 1]);
    });
  }
}

test('the head of a host ends with Probe now, the one filled button', async ({ page }) => {
  await page.goto('/hosts/c330');
  await expect(page.getByRole('heading', { level: 1, name: 'c330' })).toBeVisible();
  const { controls } = await headOf(page);
  expect(controls.map((c) => c.name.replace(/, \d+ to handle$/, ''))).toEqual([
    'Time range',
    'Pause',
    'Power',
    'Actions',
    'Probe now',
  ]);
  expect(controls.at(-1)!.filled).toBe(true);
});

test('there are 20 px under the tabs, and 24 between two cards', async ({ page }) => {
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
  expect(await under(card('Probes'), card('Jobs'))).toBe(24);

  await page.goto('/profile?tab=preferences');
  const tabs = page.getByRole('tablist');
  expect(await under(tabs, page.getByRole('tabpanel').locator('section').first())).toBe(20);

  // The filters are closer to the list they filter.
  await page.goto('/alerts');
  const list = page.getByRole('tabpanel').locator('.grid').first();
  expect(await under(list.locator('xpath=preceding-sibling::*[1]'), list)).toBe(16);
});
