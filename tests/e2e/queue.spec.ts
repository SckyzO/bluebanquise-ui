// "Slurm queue" on the Overview: added from the drawer, in its two forms, then on a phone.
import { expect, test, type Page } from '@playwright/test';
import { axeViolations } from './axe';
import { scrollWidths } from './helpers';

const queue = (page: Page) =>
  page.getByRole('main').getByRole('region', { name: 'Slurm queue', exact: true });
const drawer = (page: Page) => page.getByRole('dialog', { name: 'Display' });
const form = (page: Page, name: string) =>
  drawer(page)
    .getByRole('radiogroup', { name: 'Slurm queue, its form' })
    .getByRole('radio', { name });

test.use({ viewport: { width: 2560, height: 1270 } });

test('a person adds the queue and draws it by reason, and it stays so', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Display', exact: true }).click();
  await expect(queue(page)).toHaveCount(0);
  await drawer(page).getByRole('button', { name: 'Add Slurm queue' }).click();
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
