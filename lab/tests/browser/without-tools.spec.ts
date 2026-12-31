import { expect, test, type Page } from '@playwright/test';
import { JDOE } from './helpers';

// BBUI in live mode on a site that lacks some tools, which the lab has. The page is told so as its
// server and the packs would: no optional tool in its head, no GPU in Prometheus, 404s for a pack.

test.use({ httpCredentials: JDOE });

/** Takes Loki, slurmrestd and the GPUs from the site. Gives what the page asks, and what goes wrong. */
async function withoutTools(page: Page) {
  const seen = { asked: [] as string[], wrong: [] as string[] };
  page.on('request', (request) => seen.asked.push(new URL(request.url()).pathname));
  page.on('response', (res) => {
    if (res.status() >= 400) seen.wrong.push(`${res.status()} ${new URL(res.url()).pathname}`);
  });
  page.on('pageerror', (error) => seen.wrong.push(String(error)));
  // Before BBUI starts: its scripts wait for the whole page.
  await page.addInitScript(() => {
    new MutationObserver((_, observer) => {
      const tools = document.querySelector('meta[name="bbui-tools"]');
      if (tools === null) return;
      observer.disconnect();
      tools.setAttribute('content', '');
    }).observe(document, { childList: true, subtree: true });
  });
  await page.route('**/relay/prometheus/api/v1/query*', (route) => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (!/gpu|dcgm/i.test(searchParams.get('query') ?? '')) return route.fallback();
    const resultType = pathname.endsWith('/query_range') ? 'matrix' : 'vector';
    return route.fulfill({ json: { status: 'success', data: { resultType, result: [] } } });
  });
  return seen;
}

const askedOf = (asked: string[], tool: string) =>
  asked.filter((path) => path.includes(`/relay/${tool}/`));
/** Prometheus' answer to the inventory of the GPUs, which would list those of the lab. */
const gpuInventory = (page: Page) =>
  page.waitForResponse((res) => {
    const query = new URL(res.url()).searchParams.get('query') ?? '';
    return query.startsWith('last_over_time(DCGM') && query.endsWith('[7d])');
  });
/** The tile of what Slurm has given to jobs, under each of its names. */
const allocated = (page: Page) => page.getByText(/^CPU(,| and)?( GPU)? allocated$/);
const sidebar = (page: Page) => page.locator('aside');
const sections = (page: Page) => page.getByRole('navigation', { name: 'Host sections' });
/** The line of a service in the window that the word at the top of the Overview opens. */
async function serviceLine(page: Page, name: string) {
  await page.getByRole('button', { name: /services OK$/ }).click();
  const panel = page.getByRole('dialog', { name: 'Services' });
  return panel.getByRole('listitem').filter({ hasText: name });
}

test('a site without Loki, slurmrestd or a GPU shows the rest, and asks them nothing', async ({
  page,
}) => {
  const seen = await withoutTools(page);
  await page.goto('');
  await expect(await serviceLine(page, 'Loki')).toContainText('Not configured on this site');
  await expect(sidebar(page).getByRole('link', { name: 'Slurm', exact: true })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Logs', exact: true })).toHaveCount(0);
  await expect(page.getByText('CPU allocated', { exact: true })).toBeVisible();
  await expect(allocated(page)).toHaveCount(1);

  await page.goto('logs');
  await expect(page.getByText('Page not found')).toBeVisible();

  await page.goto('slurm');
  await expect(page.getByText(/^\d+ partitions, read every .+ by the Slurm pack$/)).toBeVisible();
  await expect(page.getByRole('region', { name: 'Jobs', exact: true })).toContainText(
    'This card needs slurmrestd, which is not configured on this site.'
  );

  // A node with GPUs, in the lab. The inventory would bring the link: the count waits for it.
  const inventory = gpuInventory(page);
  await page.goto('hosts/g042');
  await inventory;
  await expect(sections(page).getByRole('link', { name: /^Metrics/ })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(sections(page).getByRole('link', { name: /^(GPUs|Logs)/ })).toHaveCount(0);

  expect(askedOf(seen.asked, 'prometheus')).not.toEqual([]);
  expect([...askedOf(seen.asked, 'loki'), ...askedOf(seen.asked, 'slurmrestd')]).toEqual([]);
  expect(seen.wrong).toEqual([]);
});

test('a site without the Slurm pack has nothing of Slurm', async ({ page }) => {
  const seen = await withoutTools(page);
  await page.route('**/webui/slurm/**', (route) =>
    route.fulfill({ status: 404, contentType: 'text/html', body: 'Not Found' })
  );
  await page.goto('');
  await expect(await serviceLine(page, 'Slurm')).toContainText('Not installed on this site');
  await expect(sidebar(page).getByRole('link', { name: 'Hosts', exact: true })).toBeVisible();
  await expect(sidebar(page).getByRole('link', { name: 'Slurm', exact: true })).toHaveCount(0);
  await expect(page.getByText('Hosts OK', { exact: true })).toBeVisible();
  await expect(allocated(page)).toHaveCount(0);
  await expect(page.getByText(/^(Compute in production|Jobs running)$/)).toHaveCount(0);

  await page.goto('slurm');
  await expect(page.getByText('Page not found')).toBeVisible();

  await page.goto('hosts');
  await expect(page.getByText(/^488 hosts, \d+ need a look$/)).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Slurm' })).toHaveCount(0);

  await page.goto('hosts/c017');
  await expect(sections(page).getByRole('link', { name: /^Metrics/ })).toBeVisible();
  await expect(sections(page).getByRole('link', { name: /^Jobs/ })).toHaveCount(0);

  await page.waitForLoadState('networkidle');
  // The pack is asked again, in case it comes: nothing else fails.
  expect(seen.wrong.filter((line) => !line.startsWith('404 /webui/slurm/'))).toEqual([]);
});
