import { expect, type Page } from '@playwright/test';
import { amPost, call, control, HTTP, PASSWORDS } from '../lab';

/** The accounts the browser logs in with. */
export const JDOE = { username: 'jdoe', password: PASSWORDS.jdoe };
export const AKIM = { username: 'akim', password: PASSWORDS.akim };
export const ALICE = { username: 'alice', password: PASSWORDS.alice };
export const MLEFEVRE = { username: 'mlefevre', password: PASSWORDS.mlefevre };

type Fired = { labels: Record<string, string>; summary: string };

/** Fires alerts in Alertmanager as a Prometheus would, since a minute ago and for ten more. */
export const fire = (alerts: Fired[]) => {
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

/** Ends alerts that `fire` fired. */
export const resolve = (alerts: Fired[]) => {
  const now = Date.now();
  return amPost(
    alerts.map(({ labels, summary }) => ({
      labels,
      annotations: { summary },
      startsAt: new Date(now - 60_000).toISOString(),
      endsAt: new Date(now).toISOString(),
    }))
  );
};

/** A KPI tile of the Overview: the grid cell around its label. A chart below has one's label too. */
export const tile = (page: Page, label: string) =>
  page
    .getByText(label, { exact: true })
    .first()
    .locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " grid ")][1]');

const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

/** What a route of the packs or the federator answers jdoe, `path` under `/webui/`. */
export async function read<T>(path: string): Promise<T> {
  const res = await call(`${HTTP}/webui/${path}`, jdoe);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

/** A write of jdoe to a pack, or to BBUI. */
export async function send(path: string, json: unknown, method = 'POST'): Promise<void> {
  const res = await call(`${HTTP}/webui/${path}`, { ...jdoe, method, json });
  if (!res.ok) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

/** Switches on or off what BBUI proposes upstream, on the lab's site. */
export async function propose(on: boolean): Promise<void> {
  const res = await control('proposed', { on });
  if (res.status !== 200) throw new Error(`proposed: ${res.status} ${await res.text()}`);
}

/** Puts a host in maintenance as jdoe, through Supervision. */
export const startMaintenance = (host: string, reason: string) =>
  send(`supervision/api/hosts/${host}/maintenance`, { reason });

/** Ends it. A host that is not in maintenance is left as it is. */
export async function endMaintenance(host: string): Promise<void> {
  const path = `supervision/api/hosts/${host}/maintenance`;
  const res = await call(`${HTTP}/webui/${path}`, {
    ...jdoe,
    method: 'DELETE',
    json: { reason: 'ended by the lab test' },
  });
  if (!res.ok && res.status !== 409) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

/** Writes a note on a host in BBUI's store, as jdoe. */
export const addNote = (host: string, text: string) =>
  send('bbui/api/v1/notes', { hosts: host, text });

/** Takes a host in BBUI's store, as jdoe. */
export const claim = (host: string) =>
  send('bbui/api/v1/claims', { hosts: host, take_over: true }, 'PUT');

/** Lets go of it. A host that jdoe does not hold is left as it is. */
export async function release(host: string): Promise<void> {
  const path = 'bbui/api/v1/claims/release';
  const res = await call(`${HTTP}/webui/${path}`, {
    ...jdoe,
    method: 'POST',
    json: { hosts: host },
  });
  if (!res.ok && res.status !== 409) throw new Error(`${path}: ${res.status} ${await res.text()}`);
}

/** The rows of Now: `?q=` keeps those that hold a host, whose name a node set may fold. */
export const rowsOfNow = (page: Page) =>
  page.getByRole('table', { name: 'Items' }).locator('tbody tr');

/** The cell of those rows under a column. */
export async function cellOfNow(page: Page, column: string) {
  const headers = page.getByRole('table', { name: 'Items' }).getByRole('columnheader');
  let at = -1;
  // The table may not be drawn yet, and reading the texts does not wait for it.
  await expect
    .poll(async () => (at = (await headers.allTextContents()).indexOf(column)), column)
    .toBeGreaterThanOrEqual(0);
  return rowsOfNow(page).locator('th, td').nth(at);
}
