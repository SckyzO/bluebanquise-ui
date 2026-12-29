import { expect, test, type Page } from '@playwright/test';
import { drain, drawnLines, JDOE, outage, resume, unnamedNodes } from './helpers';

// Loki stops for about two minutes and starts again under two Logs pages, one that follows and one
// that is paused, while a third one opens. Alloy sends again the lines that Loki did not take, up to
// 5 min later.

test.use({ httpCredentials: JDOE });

/** In the drains of the test alone. */
const TAG = `lab outage ${Date.now()}`;
/** After so many failures in a row the page asks for the last minute first, then for the rest. */
const FAILURES = 4;

let drained: string[] = [];
test.afterEach(async () => {
  await resume(drained);
  drained = [];
});

/** The Logs page on the lines of the test, and how its questions about them went. */
async function followed(page: Page) {
  const went = { answered: 0, failed: 0 };
  const isOurs = (url: string) =>
    url.includes('/relay/loki/') && new URL(url).searchParams.get('query')!.includes(TAG);
  page.on('response', (response) => {
    if (!isOurs(response.url())) return;
    if (response.ok()) went.answered += 1;
    else went.failed += 1;
  });
  page.on('requestfailed', (request) => {
    if (isOurs(request.url())) went.failed += 1;
  });
  const filters = { contains: TAG, unit: 'bluebanquise-slurm-api', range: '30m' };
  await page.goto(`logs?${new URLSearchParams(filters)}`);
  const log = page.getByRole('log', { name: 'Host logs' });
  /** The numbers of the lines on screen, from the oldest. */
  const numbers = async () =>
    (await drawnLines(log)).map(({ text }) => Number(text.split(`${TAG} `)[1]!.split('"')[0]));
  return {
    went,
    numbers,
    status: page.getByRole('status', { name: 'Lines shown' }),
    missing: page.getByRole('alert').filter({ hasText: /^Lines from .* may be missing/ }),
  };
}

test('gives the lines written while Loki was down, once each and in order', async ({
  page,
  context,
}) => {
  // A node for each line: the pack refuses one that a job still holds.
  const nodes = await unnamedNodes(3 + FAILURES);
  const written: number[] = [];
  async function write() {
    const node = nodes[written.length]!;
    drained.push(node);
    written.push(written.length);
    await drain([node], `${TAG} ${written.length - 1}`);
  }

  await write();
  const follows = await followed(page);
  await expect.poll(follows.numbers, { timeout: 20_000 }).toEqual([0]);
  await expect(follows.status).toContainText('Following');
  const other = await context.newPage();
  const paused = await followed(other);
  await expect.poll(paused.numbers).toEqual([0]);
  await other.getByRole('button', { name: 'Pause' }).click();
  await expect(paused.status).toContainText('Stopped, 0 new lines since.');
  outage.say('ready');

  await outage.stopped();
  // Now, so that it has seen two failures at least: one alone would be no outage.
  const third = await context.newPage();
  const late = await followed(third);
  await expect(third.getByText('The query failed')).toBeVisible({ timeout: 30_000 });
  follows.went.failed = 0;
  paused.went.failed = 0;
  await write();
  for (let failures = 1; failures <= FAILURES; failures++) {
    // Two failures 30 s apart, and each can take BBUI 10 s.
    await expect
      .poll(() => follows.went.failed, { timeout: 60_000 })
      .toBeGreaterThanOrEqual(failures);
    await write();
  }
  await expect.poll(() => paused.went.failed, { timeout: 60_000 }).toBeGreaterThanOrEqual(FAILURES);
  const stale = page.getByRole('main').getByText(/^Could not refresh: /);
  await expect(stale).toBeVisible();
  await expect(follows.status).not.toContainText('Following');
  expect(await follows.numbers()).toEqual([0]);
  outage.say('seen');

  await expect(stale).toHaveCount(0, { timeout: 100_000 });
  await write();
  await expect.poll(follows.numbers, { timeout: 330_000 }).toEqual(written);
  await expect(follows.status).toContainText('Following');
  const counted = `Stopped, at least ${written.length - 1} new lines since.`;
  await expect(paused.status).toContainText(counted, { timeout: 30_000 });
  // Each question still reaches back over the outage, and brings all of them again.
  const { answered } = follows.went;
  await expect.poll(() => follows.went.answered, { timeout: 60_000 }).toBeGreaterThan(answered + 2);
  expect(await follows.numbers()).toEqual(written);
  await expect(paused.status).toContainText(counted);
  expect(await paused.numbers()).toEqual([0]);

  // The page opened during the outage may lack the lines that came late, until it reads again.
  await expect(late.missing).toBeVisible({ timeout: 400_000 });
  await third.getByRole('button', { name: 'Read again' }).click();
  await expect(late.missing).toHaveCount(0);
  // Loki lost the first line as it stopped: the lab keeps its data in memory, and Alloy had sent it.
  await expect.poll(late.numbers).toEqual(written.slice(1));
  // The two others went back over the whole outage: they would say so within 30 s of the third one,
  // which is as far apart as their first answers were.
  const counts = [follows.went.answered, paused.went.answered];
  await expect
    .poll(() => Math.min(follows.went.answered - counts[0]!, paused.went.answered - counts[1]!), {
      timeout: 90_000,
    })
    .toBeGreaterThan(9);
  await expect(follows.missing).toHaveCount(0);
  await expect(paused.missing).toHaveCount(0);
});
