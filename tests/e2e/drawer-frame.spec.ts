// What every drawer shares, in a browser: how it comes and goes, its foot, and what it leaves in sight.
import { expect, test, type Page } from '@playwright/test';
import { freeze } from '../still';
import { boxes, scrollWidths } from './helpers';

/** Each drawer of BBUI: its page, what opens it, its title, and its buttons once it is open. */
const DRAWERS: {
  name: string;
  url: string;
  open: (page: Page) => Promise<void>;
  foot: (string | RegExp)[];
  /** On a phone, when it has others there. */
  phone?: (string | RegExp)[];
}[] = [
  {
    name: 'a log line',
    url: '/logs',
    open: async (page) =>
      page
        .getByRole('log', { name: 'Host logs' })
        .getByRole('button', { name: /INFO|WARN|ERROR|DEBUG/ })
        .first()
        .click(),
    foot: [],
  },
  {
    name: 'an alert',
    url: '/alerts',
    open: async (page) => page.locator('[data-alert-fp]').first().click(),
    foot: ['Silence host 2 h', 'Silence this alert 2 h'],
  },
  {
    name: 'a plan',
    url: '/operations?tab=planned',
    open: async (page) =>
      page
        .getByRole('main')
        .getByRole('button', { name: /rack r02 firmware/ })
        .filter({ visible: true })
        .first()
        .click(),
    foot: ['Cancel…'],
  },
  {
    name: 'an issue',
    url: '/operations',
    open: async (page) => {
      const row = page.locator('[data-row-key="c145"][tabindex="0"]').filter({ visible: true });
      await row.first().focus();
      await page.keyboard.press('Enter');
    },
    foot: ['Probe now', 'Power', /^Actions/, 'Assign to me'],
    phone: [/^Actions/, 'Assign to me'],
  },
  {
    name: 'a rack',
    url: '/',
    open: async (page) => {
      await page.getByRole('main').getByText('Racks', { exact: true }).first().click();
      await page.locator('[data-unit="r05"]').first().click();
    },
    foot: ['Drain…', 'Start maintenance…'],
  },
  {
    name: 'Display',
    url: '/',
    open: async (page) => page.getByRole('button', { name: 'Display', exact: true }).click(),
    foot: ['Reset'],
  },
  {
    name: 'Widgets',
    url: '/',
    open: async (page) => page.getByRole('button', { name: /^Add( widget)?$/ }).click(),
    foot: ['Reset'],
  },
  {
    name: 'Test a probe',
    url: '/hosts/c017/probes',
    open: async (page) => page.getByRole('button', { name: 'Test a probe…' }).click(),
    foot: ['Add it to a group…', 'Run'],
  },
  {
    name: 'Add a probe',
    url: '/hosts?tab=groups',
    open: async (page) => page.getByRole('button', { name: 'Add a probe…' }).click(),
    foot: ['Try it', 'Copy the lines'],
  },
];

/** The drawer of BBUI: Customize, closed, is on every page too. */
const drawer = (page: Page) => page.getByRole('dialog').filter({ visible: true });

/**
 * From now on, each slide of a drawer, once it ends, and each place its left edge has had.
 * A slide is read from its transition, not from the places: a slow machine may draw three pictures
 * of it.
 */
const watch = (page: Page) =>
  page.evaluate(() => {
    const seen = window as unknown as Seen;
    seen.stop?.();
    const slides: string[] = [];
    const places = new Set<number>();
    const known = new Set<Animation>();
    const panels = () => document.querySelectorAll('[role="dialog"]');
    // As soon as the page changes, before the next picture: a transition has started by then.
    const changes = new MutationObserver(() => {
      for (const slide of [...panels()].flatMap((el) => el.getAnimations())) {
        if (known.has(slide) || !(slide instanceof CSSTransition)) continue;
        known.add(slide);
        if (slide.transitionProperty !== 'translate') continue;
        const [from, to] = (slide.effect as KeyframeEffect).getKeyframes();
        const isSeen = Number(slide.effect!.getComputedTiming().duration) >= 100;
        const way = `${String(from!.translate)} to ${String(to!.translate)}${isSeen ? '' : ', too fast'}`;
        // A drawer taken away on its way cancels its slide.
        slide.finished.then(
          () => slides.push(way),
          () => slides.push(`${way}, cut`)
        );
      }
    });
    changes.observe(document.body, { subtree: true, childList: true, attributeFilter: ['class'] });
    let next = 0;
    const look = () => {
      for (const el of panels()) {
        const { left } = el.getBoundingClientRect();
        // Customize stays out of the window.
        if (left < innerWidth) places.add(Math.round(left));
      }
      next = requestAnimationFrame(look);
    };
    look();
    seen.slides = slides;
    seen.places = places;
    seen.stop = () => {
      changes.disconnect();
      cancelAnimationFrame(next);
    };
  });
interface Seen {
  slides: string[];
  places: Set<number>;
  stop?: () => void;
}
const slides = (page: Page) => page.evaluate(() => (window as unknown as Seen).slides);
const places = (page: Page) => page.evaluate(() => (window as unknown as Seen).places.size);

for (const { name, url, open } of DRAWERS) {
  test(`${name} slides in and out, and goes at once without motion`, async ({ page }) => {
    await page.setViewportSize({ width: 1920, height: 1080 });
    await page.goto(url);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    // Customize, closed.
    const panels = page.locator('[data-overlay-root][role="dialog"]');
    const others = await panels.count();
    for (const isStill of [false, true]) {
      await page.emulateMedia({ reducedMotion: isStill ? 'reduce' : 'no-preference' });
      await watch(page);
      await open(page);
      await expect(drawer(page).getByRole('heading', { level: 2 })).toBeVisible();
      if (!isStill) await expect.poll(() => slides(page)).toEqual(['100% to 0px']);
      await expect.poll(() => drawer(page).evaluate((el) => el.getAnimations().length)).toBe(0);
      if (isStill) {
        await expect.poll(() => places(page)).toBe(1);
        expect(await slides(page)).toEqual([]);
      }
      await watch(page);
      await page.keyboard.press('Escape');
      await expect(panels).toHaveCount(others);
      expect(await slides(page)).toEqual(isStill ? [] : ['0px to 100%']);
      if (isStill) expect(await places(page)).toBeLessThanOrEqual(1);
    }
  });
}

for (const width of [2560, 390]) {
  test(`every foot is one line of buttons, as high in each drawer, at ${width} px`, async ({
    page,
  }) => {
    test.slow();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    const heights = new Set<number>();
    for (const { name, url, open, foot, phone } of DRAWERS) {
      await test.step(name, async () => {
        const names = (width < 640 && phone) || foot;
        await page.goto(url);
        await open(page);
        await expect(drawer(page).getByRole('heading', { level: 2 })).toBeFocused();
        expect(await scrollWidths(page, width)).toEqual([]);
        // The head, the body, then the foot if it has one.
        const last = drawer(page).locator('> *').nth(2);
        if (names.length === 0) {
          await expect(last).toHaveCount(0);
          return;
        }
        for (const [i, button] of names.entries()) {
          await expect(last.getByRole('button').nth(i)).toHaveAccessibleName(button);
        }
        await expect(last.getByRole('button')).toHaveCount(names.length);
        await expect(last.getByRole('link')).toHaveCount(0);
        const all = await boxes(
          page,
          last,
          ...names.map((_, i) => last.getByRole('button').nth(i))
        );
        const [line, ...buttons] = all;
        heights.add(line!.height);
        // One line, whole in the foot.
        expect(new Set(buttons.map((b) => `${b.y} ${b.height}`)).size).toBe(1);
        expect(buttons[0]!.x).toBeGreaterThanOrEqual(line!.x);
        expect(buttons.at(-1)!.x + buttons.at(-1)!.width).toBeLessThanOrEqual(
          line!.x + line!.width
        );
      });
    }
    expect([...heights]).toHaveLength(1);
  });
}

for (const width of [1366, 2560]) {
  test(`a plan of Sunday is beside its drawer, not under it, at ${width} px`, async ({ page }) => {
    // A Friday: the week on screen has the Sunday of the plan.
    await freeze(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/operations?tab=planned');
    const plan = page
      .getByRole('group', { name: /^Schedule for/ })
      .getByRole('button', { name: /Storage move/ });
    await plan.click();
    await expect(drawer(page).getByRole('heading', { level: 2 })).toBeVisible();
    await expect
      .poll(async () => {
        const [event, panel] = await boxes(page, plan, drawer(page));
        return event.x + event.width - panel.x;
      })
      .toBeLessThanOrEqual(0);
  });
}

test('another row takes the place of the one in the open drawer', async ({ page }) => {
  await page.goto('/alerts');
  const rows = page.locator('[data-alert-fp]');
  await rows.nth(0).click();
  await expect(drawer(page).getByRole('heading', { level: 2 })).toBeFocused();
  const first = new URL(page.url()).searchParams.get('alert');
  await rows.nth(1).click();
  await expect.poll(() => new URL(page.url()).searchParams.get('alert')).not.toBe(first);
  await expect(drawer(page)).toHaveCount(1);
  await page.keyboard.press('Escape');
  await expect(drawer(page)).toHaveCount(0);
  await expect(rows.nth(1)).toBeFocused();
});
