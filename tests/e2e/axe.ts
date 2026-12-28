// The accessibility scan of axe.spec.ts. Not a spec itself: Playwright collects `*.spec.ts` only.
import { expect, type Page } from '@playwright/test';
import axe from 'axe-core';

// Faults of Cosmos 0.21.0, not of the app: docs/cosmos-ports.md, "Still open", its bullets on the
// hidden `Tooltip` and on the open `Menu`. Each is left out for its rule on its element only.
const KNOWN = [
  { rule: 'region', selector: 'body > [role="tooltip"], body > [role="tooltip"] *' },
  { rule: 'region', selector: '[role="menu"], [role="menu"] *' },
];

/**
 * How many px of the page are below the fold. The app scrolls in `main`, in a box around it, or in
 * the frame of a table that fills the page.
 */
const belowFold = (page: Page) =>
  page.evaluate(() => {
    let hidden = 0;
    const framed = document.querySelector('[data-fills-page] table');
    for (let el = framed ?? document.querySelector('main'); el; el = el.parentElement) {
      hidden = Math.max(hidden, el.scrollHeight - el.clientHeight);
    }
    return hidden;
  });

/**
 * What axe finds wrong on the page as it is now, one line per element, as
 * "color-contrast (serious) on .hint: #6a7282 on #f3f4f6, 4.39 for 4.5:1"; empty when all is well.
 * A rule that axe could not run is a line too: it would otherwise pass without having looked. What
 * axe cannot decide is not: the contrast of a text that a sideways scroll hides, or of one letter.
 */
export async function axeViolations(page: Page): Promise<string[]> {
  // axe reads no contrast below the fold, and its contrast rule stops with an error on a table that
  // goes past it: the viewport grows to the whole page first, and again if a line wraps meanwhile.
  await page.evaluate(async () => void (await document.fonts.ready));
  await expect(async () => {
    const { width, height } = page.viewportSize()!;
    await page.setViewportSize({ width, height: height + (await belowFold(page)) });
    expect(await belowFold(page)).toBe(0);
  }).toPass({ timeout: 10_000 });

  // Not addScriptTag: the runtime image's CSP refuses an inline script. evaluate goes through the
  // browser's debugger protocol, which the CSP does not stop.
  await page.evaluate(axe.source);
  return page.evaluate(async (known) => {
    const { axe: scanner } = window as unknown as { axe: typeof axe };
    const { violations, incomplete } = await scanner.run({ elementRef: true });
    const failed = incomplete.flatMap(({ id, error }) =>
      error ? [`${id} could not run: ${error.message}`] : []
    );
    const found = violations.flatMap(({ id, help, nodes }) =>
      nodes
        .filter(
          ({ element }) =>
            !known.some(({ rule, selector }) => rule === id && element?.matches(selector))
        )
        .map(({ impact, target, any }) => {
          const contrast = any.find((check) => check.id === 'color-contrast')?.data;
          const why = contrast
            ? `${contrast.fgColor} on ${contrast.bgColor}, ${contrast.contrastRatio} for ${contrast.expectedContrastRatio}`
            : help;
          return `${id} (${impact}) on ${target.join(' ')}: ${why}`;
        })
    );
    return [...failed, ...found];
  }, KNOWN);
}
