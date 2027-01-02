import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ALICE } from './helpers';

// The settings of a live site, read from the config.json the lab's template gives.

const TEMPLATE = 'lab/config/bbui/config.json.template';
const { alerts, slurm, logs } = JSON.parse(readFileSync(TEMPLATE, 'utf8')) as {
  alerts: { hostDown: string };
  slurm: { timeZone: string };
  logs: { labels: { group: string }; datasource: string };
};

test.use({ httpCredentials: ALICE });

test('an admin reads the values the template gives', async ({ page }) => {
  await page.goto('');
  await page.locator('aside').getByRole('link', { name: 'Settings', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  const card = page.getByRole('region', { name: 'Alerts and hosts', exact: true });
  await expect(card.getByText(alerts.hostDown, { exact: true })).toBeVisible();
  const slurmCard = page.getByRole('region', { name: 'Slurm', exact: true });
  await expect(slurmCard.getByText(slurm.timeZone, { exact: true })).toBeVisible();
  const loki = page.getByRole('region', { name: 'Logs', exact: true });
  await expect(loki.getByText(logs.labels.group, { exact: true })).toBeVisible();
  await expect(loki.getByText(logs.datasource, { exact: true })).toBeVisible();
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
});
