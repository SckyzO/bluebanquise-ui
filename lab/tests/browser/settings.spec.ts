import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ALICE } from './helpers';

// The settings of a live site, read from the config.json the lab's template gives.

const TEMPLATE = 'lab/config/bbui/config.json.template';
const { alerts } = JSON.parse(readFileSync(TEMPLATE, 'utf8')) as { alerts: { hostDown: string } };

test.use({ httpCredentials: ALICE });

test('an admin reads the alert that says a host is down as the template has it', async ({
  page,
}) => {
  await page.goto('');
  await page.locator('aside').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const card = page.getByRole('region', { name: 'Alerts and hosts', exact: true });
  await expect(card.getByText(alerts.hostDown, { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
});
