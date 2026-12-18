import { expect, it } from 'vitest';
import { call, HTTP, PASSWORDS } from './lab';

// Test 6 of the lab: every pack's `api/summary` has the shape of the federator README's example,
// contract 1 and every field, through Apache and for a viewer.

const STATES = ['ok', 'error', 'maintenance', 'unknown'];

// Supervision and Operation know every host of the inventory, Slurm its nodes only.
it.each([
  ['supervision', 488],
  ['operation', 488],
  ['slurm', 448],
])('%s answers the summary contract 1, with %i hosts', async (pack, count) => {
  const res = await call(`${HTTP}/webui/${pack}/api/summary`, {
    user: 'akim',
    password: PASSWORDS.akim,
  });
  expect(res.status).toBe(200);
  const summary = (await res.json()) as Record<string, unknown> & {
    cluster: Record<string, unknown>;
    hosts: Record<string, Record<string, unknown>>;
  };

  expect(Object.keys(summary).sort()).toEqual([
    'as_of',
    'cluster',
    'contract',
    'hosts',
    'pack',
    'refresh',
    'version',
  ]);
  expect(summary.contract).toBe(1);
  expect(summary.pack).toBe(pack);
  expect(Number.isInteger(summary.as_of), 'as_of').toBe(true);
  expect(Number.isInteger(summary.refresh), 'refresh').toBe(true);

  expect(Object.keys(summary.cluster).sort()).toEqual(['state', 'text']);
  expect(STATES).toContain(summary.cluster.state);

  const hosts = Object.entries(summary.hosts);
  expect(hosts).toHaveLength(count);
  for (const [name, host] of hosts) {
    expect(Object.keys(host).sort(), name).toEqual(['as_of', 'state', 'text', 'url']);
    expect(host.url, name).toBe(`hosts/${name}`);
  }
});
