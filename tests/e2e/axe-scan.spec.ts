import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';

// The scan itself, on a page of its own: what it waits for, and what it must still find.
const show = (page: Page, style: string) =>
  page.setContent(`<!doctype html>
    <html lang="en">
      <head>
        <title>A notification</title>
        <style>
          body { background: #fff; color: #000 }
          p { font-size: 16px }
          @keyframes fade { from { opacity: 0.2 } to { opacity: 1 } }
          ${style}
        </style>
      </head>
      <body><main><h1>A page</h1><p>Read me</p></main></body>
    </html>`);

const PALE = [expect.stringMatching(/^color-contrast \(serious\) on p: /)];

test('a text that is still fading in is read once it is shown', async ({ page }) => {
  // Pale until the last moment, so that a slow machine cannot reach the scan after the fade.
  await show(page, 'p { animation: fade 1.5s steps(1) }');
  expect(await axeViolations(page)).toEqual([]);
});

test('a text too pale once it is shown is found', async ({ page }) => {
  await show(page, 'p { color: #aaa; animation: fade 0.4s linear }');
  expect(await axeViolations(page)).toEqual(PALE);
});

for (const [name, animation] of [
  ['with no end', 'fade 1000s linear infinite'],
  ['that is paused', 'fade 1s linear paused'],
]) {
  test(`an animation ${name} does not hold the scan`, async ({ page }) => {
    await show(page, `p { animation: ${animation} }`);
    expect(await axeViolations(page)).toEqual(PALE);
  });
}
