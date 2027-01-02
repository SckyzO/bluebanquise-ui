// "Slurm queue" on the Overview: added from the drawer, in its two forms, on a phone, then as a viewer has it.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { scrollWidths, switchRole } from './helpers';

const queue = (page: Page) =>
  page.getByRole('main').getByRole('region', { name: 'Slurm queue', exact: true });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Widgets' });
const form = (page: Page, name: string) =>
  drawer(page)
    .getByRole('radiogroup', { name: 'Slurm queue, its form' })
    .getByRole('radio', { name });

test.use({ viewport: { width: 2560, height: 1270 } });

test('a person adds the queue and draws it by reason, and it stays so', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Add widget', exact: true }).click();
  await expect(queue(page)).toHaveCount(0);
  await drawer(page).getByRole('button', { name: 'Add Slurm queue', exact: true }).click();
  const partitions = queue(page).getByRole('table');
  await expect(partitions.getByRole('row', { name: /^cpu / })).toBeVisible();
  await expect(partitions.getByRole('row', { name: /^gpu / })).toBeVisible();
  await expect(queue(page)).toContainText(/\d+ jobs wait, the oldest for /);

  await form(page, 'Reasons').click();
  await expect(partitions).toHaveCount(0);
  await expect(queue(page)).toContainText('behind other jobs');
  await page.reload();
  await expect(queue(page)).toContainText('behind other jobs');
});

for (const width of [2560, 390]) {
  for (const name of ['partitions', 'reasons']) {
    test(`by ${name}, it fits in ${width} px and has no fault for axe`, async ({ page }) => {
      const overview = { widgets: [['queue'], ['load']], forms: { queue: name } };
      await page.route('**/config.json', (route) => route.fulfill({ json: { overview } }));
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await expect(queue(page)).toContainText('Priority');
      expect(await scrollWidths(page, width)).toEqual([]);
      expect(await axeViolations(page)).toEqual([]);
    });
  }
}

test('on a phone, the words of a long reason are read whole', async ({ page }) => {
  const overview = { widgets: [['queue']], forms: { queue: 'reasons' } };
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const reason = queue(page).getByTitle('QOSMaxCpuPerUserLimit the user is at their limit');
  await expect(reason).toBeVisible();
  const cut = (el: Element) => el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight;
  expect(await reason.evaluate(cut)).toBe(false);
});

test('on a phone, the drawer has the choice of the form', async ({ page }) => {
  const overview = { widgets: [['queue']] };
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview } }));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect(queue(page).getByRole('table')).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await form(page, 'Reasons').click();
  await expect(form(page, 'Reasons')).toBeChecked();
  expect(await scrollWidths(page, 390)).toEqual([]);
  expect(await axeViolations(page)).toEqual([]);
  await drawer(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(queue(page)).toContainText('behind other jobs');
});

test('a viewer has the totals in the place of the jobs', async ({ page }) => {
  const overview = { widgets: [['queue'], ['load']] };
  await page.route('**/config.json', (route) => route.fulfill({ json: { overview } }));
  await page.goto('/');
  await expect(queue(page).getByRole('table')).toBeVisible();
  await switchRole(page, 'Viewer');
  await expect(queue(page).getByRole('table')).toHaveCount(0);
  await expect(queue(page).getByRole('definition')).toHaveText([/^\d+$/, /^\d+$/]);
  await expect(queue(page)).toContainText('needs the operator level');
  await expect(queue(page).getByRole('link')).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
});
