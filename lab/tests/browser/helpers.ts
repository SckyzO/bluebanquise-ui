import type { Page } from '@playwright/test';
import { amPost, PASSWORDS } from '../lab';

/** The accounts the browser logs in with. */
export const JDOE = { username: 'jdoe', password: PASSWORDS.jdoe };
export const AKIM = { username: 'akim', password: PASSWORDS.akim };
export const ALICE = { username: 'alice', password: PASSWORDS.alice };

/** Fires alerts in Alertmanager as a Prometheus would, since a minute ago and for ten more. */
export const fire = (alerts: { labels: Record<string, string>; summary: string }[]) => {
  const now = Date.now();
  return amPost(
    alerts.map(({ labels, summary }) => ({
      labels,
      annotations: { summary },
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now + 600_000).toISOString(),
    }))
  );
};

/** A KPI tile of the Overview: the grid cell around its label. A chart below has one's label too. */
export const tile = (page: Page, label: string) =>
  page
    .getByText(label, { exact: true })
    .first()
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " grid ")][1]');
