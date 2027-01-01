import { expect, it } from 'vitest';
import { LIVE_DEFAULTS, validateConfig } from '../../src/config';
import { fromStorageFree, fromStorageUsed } from '../../src/data/normalize';
import { fileSystemStates, STORAGE_RANGE_MS, STORAGE_STEP_MS } from '../../src/data/storage';
import type { PromQueryRangeResponse, PromQueryResponse } from '../../src/data/wire';
import { call, HTTP, PASSWORDS } from './lab';

// The two expressions that the lab's config.json gives for the widget "Storage", asked of the real
// Prometheus through Apache and the relay, as a viewer.

const akim = { user: 'akim', password: PASSWORDS.akim };
const BBUI = `${HTTP}/webui/bbui/`;

async function ask<T>(path: 'query' | 'query_range', params: Record<string, string>): Promise<T> {
  const res = await call(
    `${BBUI}relay/prometheus/api/v1/${path}?${new URLSearchParams(params)}`,
    akim
  );
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

it('gives each shared file system once, with the space left, and not the disk of a node', async () => {
  const res = await call(`${BBUI}config.json`, akim);
  const { kpis } = validateConfig(await res.json(), LIVE_DEFAULTS).config;
  const read = async () => {
    const end = Math.floor(Date.now() / 1000);
    const used = await ask<PromQueryRangeResponse>('query_range', {
      query: kpis.storageUsed!,
      start: String(end - STORAGE_RANGE_MS / 1000),
      end: String(end),
      step: String(STORAGE_STEP_MS / 1000),
    });
    const free = await ask<PromQueryResponse>('query', {
      query: kpis.storageFree!,
      time: String(end),
    });
    return {
      states: fileSystemStates(fromStorageUsed(used, end * 1000)),
      free: fromStorageFree(free),
    };
  };
  // The lab has just started: a few scrapes give every series.
  await expect
    .poll(async () => (await read()).states.map((s) => s.mountpoint), {
      timeout: 60_000,
      interval: 2_000,
    })
    .toEqual(['/scratch', '/archive', '/home', '/software']);
  const { states, free } = await read();
  expect([...free.keys()].sort()).toEqual(states.map((s) => s.mountpoint).sort());
  for (const { percent, silentSince, mountpoint } of states) {
    expect(percent).toBeGreaterThan(0);
    expect(percent).toBeLessThanOrEqual(100);
    expect(silentSince).toBeNull();
    expect(free.get(mountpoint)).toBeGreaterThan(0);
  }
}, 90_000);
