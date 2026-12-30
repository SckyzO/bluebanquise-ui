// What the parts `load`, `refresh` and `memory` share: a page of a site in Chromium, and what the
// browser says of its work.
import { chromium, type Browser, type CDPSession, type Page } from '@playwright/test';
import type { PageOf } from './pages';
import { authorization, type Site } from './sites';

const WINDOW = { width: 1920, height: 1080 };
/** How long nothing must be on its way for a page to be at rest: a few looks in a row. */
const LOOK_MS = 20;
const CALM_LOOKS = 3;
const NEVER_MS = 60_000;

export type Opened = {
  page: Page;
  cdp: CDPSession;
  /** Resolves once no request of the page is on its way. */
  quiet(looks?: number): Promise<void>;
  close(): Promise<void>;
};

type Seen = { shownAt: number | null; longestMs: number };
declare global {
  interface Window {
    speed: Seen;
  }
}

/** Runs in the page before its own code: notes the first image with `selector`, and the long tasks. */
function watch(selector: string) {
  const seen: Seen = { shownAt: null, longestMs: 0 };
  window.speed = seen;
  const look = () => {
    if (document.querySelector(selector) === null) requestAnimationFrame(look);
    else seen.shownAt = performance.now();
  };
  requestAnimationFrame(look);
  new PerformanceObserver((list) => {
    for (const { duration } of list.getEntries()) {
      seen.longestMs = Math.max(seen.longestMs, duration);
    }
  }).observe({ type: 'longtask', buffered: true });
}

export const startBrowser = (): Promise<Browser> => chromium.launch();

/** A new page with an empty cache, `of` not asked for yet. The login goes with each request. */
export async function newPage(browser: Browser, site: Site, of: PageOf): Promise<Opened> {
  const context = await browser.newContext({
    baseURL: `${site.url}/webui/bbui/`,
    extraHTTPHeaders: { authorization: authorization('jdoe') },
    viewport: WINDOW,
    // The charts draw at once, as in the pictures of the wiki.
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  let onTheirWay = 0;
  page.on('request', () => onTheirWay++);
  page.on('requestfinished', () => onTheirWay--);
  page.on('requestfailed', () => onTheirWay--);
  await page.addInitScript(watch, of.shows);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  return {
    page,
    cdp,
    async quiet(looks = CALM_LOOKS) {
      const start = performance.now();
      for (let calm = 0; calm < looks; calm = onTheirWay === 0 ? calm + 1 : 0) {
        if (performance.now() - start > NEVER_MS) throw new Error(`${of.name} is never at rest`);
        await new Promise((resolve) => setTimeout(resolve, LOOK_MS));
      }
    },
    close: () => context.close(),
  };
}

/** Asks for the page and waits for its data. Gives when it was there, ms from the address on. */
export async function openPage({ page }: Opened, of: PageOf): Promise<number> {
  await page.goto(of.path);
  const shown = await page.waitForFunction(() => window.speed.shownAt, undefined, {
    timeout: NEVER_MS,
  });
  return (await shown.jsonValue())!;
}

/** The longest task since the last call, ms: 0 when none passed 50 ms, which the browser calls long. */
export const longestTask = ({ page }: Opened): Promise<number> =>
  page.evaluate(() => {
    const { longestMs } = window.speed;
    window.speed.longestMs = 0;
    return longestMs;
  });

/** The time the page's main thread has worked since it opened, and the part of its scripts, ms. */
export async function workOf({ cdp }: Opened): Promise<{ all: number; script: number }> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  const ms = (name: string) => metrics.find((m) => m.name === name)!.value * 1000;
  return { all: ms('TaskDuration'), script: ms('ScriptDuration') };
}
