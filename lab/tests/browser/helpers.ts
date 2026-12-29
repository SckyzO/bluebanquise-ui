import { existsSync, writeFileSync } from 'node:fs';
import { expect, type Locator, type Page } from '@playwright/test';
import { expand, fold } from '../../../src/data/nodeset';
import type { SlurmHosts, SlurmrestdJobs } from '../../../src/data/wire';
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

/**
 * The last `count` nodes that are in production and that no job of the Slurm pack has named yet:
 * what a page says of them can only come from the test.
 */
export async function unnamedNodes(count: number): Promise<string[]> {
  const { jobs } = await read<{ jobs: { hosts: string }[] }>('slurm/api/jobs');
  const named = new Set(jobs.flatMap(({ hosts }) => expand(hosts)));
  const { hosts } = await read<SlurmHosts>('slurm/api/hosts');
  const nodes = hosts
    .filter(({ host, state }) => state === 'ok' && !named.has(host))
    .map(({ host }) => host);
  expect(nodes.length).toBeGreaterThanOrEqual(count);
  return nodes.slice(-count);
}

/** Drains nodes as jdoe, through Slurm. */
export const drain = (hosts: string[], reason: string) =>
  send('slurm/api/drain', { hosts: fold(hosts), reason });

/**
 * Puts them back in production, and waits until they are. The pack takes a node that is not
 * drained too, and its job fails.
 */
export async function resume(hosts: string[]): Promise<void> {
  if (hosts.length === 0) return;
  await send('slurm/api/resume', { hosts: fold(hosts) });
  const left = async () =>
    (await read<SlurmHosts>('slurm/api/hosts')).hosts
      .filter(({ host, state }) => hosts.includes(host) && state !== 'ok')
      .map(({ host }) => host);
  await expect.poll(left, { timeout: 20_000 }).toEqual([]);
}

/** The lines a log viewer draws, those in its view: what each says, and its level. */
export const drawnLines = (log: Locator) =>
  log
    .locator(':scope > div:not([aria-hidden]) > [data-index]')
    .evaluateAll((rows) =>
      (rows as HTMLElement[]).map((row) => ({ text: row.textContent, level: row.dataset.level }))
    );

const MARKERS = 'test-results/lab-outage';

/** What a test of an outage says to lab/lab.sh, which stops the tool: a browser cannot reach docker. */
export const outage = {
  /** `ready`: the tool can stop. `seen`: it can start again. */
  say: (marker: 'ready' | 'seen') => writeFileSync(`${MARKERS}/${marker}`, ''),
  stopped: () =>
    expect.poll(() => existsSync(`${MARKERS}/stopped`), { timeout: 30_000 }).toBe(true),
};

/** Writes a note on a host in BBUI's store, as jdoe. */
export const addNote = (host: string, text: string) =>
  send('bbui/api/v1/notes', { hosts: host, text });

type Account = { username: string; password: string };
const storeAs = (
  { username: user, password }: Account,
  path: string,
  method: string,
  json: object
) => call(`${HTTP}/webui/bbui/api/v1/${path}`, { user, password, method, json });

/** Takes hosts in BBUI's store, from whoever has them. */
export async function claimAs(who: Account, hosts: string[]): Promise<void> {
  const res = await storeAs(who, 'claims', 'PUT', { hosts: fold(hosts), take_over: true });
  if (!res.ok) throw new Error(`claims: ${res.status} ${await res.text()}`);
}

/** Lets go of them. Hosts that the account does not hold are left as they are. */
export async function releaseAs(who: Account, hosts: string[]): Promise<void> {
  const res = await storeAs(who, 'claims/release', 'POST', { hosts: fold(hosts) });
  if (!res.ok && res.status !== 409) throw new Error(`release: ${res.status} ${await res.text()}`);
}

/** The same of one host, as jdoe. */
export const claim = (host: string) => claimAs(JDOE, [host]);
export const release = (host: string) => releaseAs(JDOE, [host]);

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

/** The jobs that slurmrestd gives BBUI's pages, by state, as the relay answers jdoe. */
export async function slurmJobs() {
  const { jobs } = await read<SlurmrestdJobs>('bbui/relay/slurmrestd/jobs');
  const inState = (state: string) => jobs.filter(({ job_state }) => job_state.includes(state));
  return { running: inState('RUNNING'), pending: inState('PENDING') };
}

/** What a table of jobs says of each: its first cells, the job, its name and its user. */
export const drawnJobs = (table: Locator) =>
  table
    .locator('tbody tr')
    .evaluateAll((rows) =>
      (rows as HTMLTableRowElement[]).map((row) =>
        Array.from(row.cells, (cell) => cell.innerText.trim()).slice(0, 3)
      )
    );

/** The same of the jobs of slurmrestd. */
export const saidOf = (jobs: SlurmrestdJobs['jobs']) =>
  jobs.map(({ job_id, name, user_name }) => [String(job_id), name, user_name]);

/** The pages of an operator's sidebar, each with a line that it has from what it reads. */
const PAGES = [
  { name: 'Operations', shows: /^.+, 488 hosts\. You are jdoe \(operator\)\.$/ },
  { name: 'Hosts', shows: /^488 hosts, \d+ need a look$/ },
  { name: 'Slurm', shows: /^\d+ partitions, read every .+ by the Slurm pack$/ },
  { name: 'Alerts', shows: /^\d+ alerts? in \d+ groups?, grouped by alertname/ },
  { name: 'Logs', shows: /^[1-9]\d* newest lines of the last .+ shown/ },
  { name: 'Overview', shows: /^of \d+ issues?, oldest .+ \(.+\)$/ },
];

/** Opens every page of the sidebar as jdoe, and waits for what each shows. `then` runs on each. */
export async function openEveryPage(page: Page, then?: () => Promise<void>): Promise<void> {
  const sidebar = page.locator('aside');
  for (const { name, shows } of PAGES) {
    await sidebar.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeAttached();
    await expect(page.getByText(shows).first()).toBeVisible();
    await then?.();
  }
}
