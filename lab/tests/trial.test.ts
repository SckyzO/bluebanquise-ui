import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_ALERT_RULES } from '../../src/data/hostOf';
import { GPU_SERIES, trialFailedQuery, trialPastQuery } from '../../src/data/promql';
import { countFailed, joinPoints, readTrial } from '../../src/data/trial';
import type {
  PromAnyResponse,
  PromQueryRangeResponse,
  PromQueryResponse,
  SupervisionProbes,
} from '../../src/data/wire';
import { call, control, HTTP, PASSWORDS } from './lab';

// What the trial of a query reads: the scripts that the Supervision pack has (proposal 12 of
// lab/reference/README.md), and the answers of a real Prometheus, behind BBUI's relay.

const PROBES = `${HTTP}/webui/supervision/api/probes`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

async function propose(on: boolean): Promise<void> {
  const res = await control('proposed', { on });
  if (res.status !== 200) throw new Error(`proposed: ${res.status} ${await res.text()}`);
}

describe('the scripts installed, behind Apache', () => {
  afterEach(() => propose(true));

  it('are for an operator, with the one that asks Prometheus, and one can be run alone', async () => {
    const res = await call(PROBES, jdoe);
    expect(res.status).toBe(200);
    const { test, probes } = (await res.json()) as SupervisionProbes;
    expect(test).toBe(true);
    expect(probes).toContainEqual(
      expect.objectContaining({ name: 'check_prometheus', runs_on: 'management' })
    );
    expect((await call(PROBES, akim)).status).toBe(403);
    expect((await call(PROBES)).status).toBe(401);
  });

  it('are not there with the proposals off', async () => {
    await propose(false);
    expect((await call(PROBES, jdoe)).status).toBe(404);
  });
});

describe('a query, on the Prometheus of the site', () => {
  const QUERY = `max by (host) (${GPU_SERIES.gpuMemoryTemperature.name})`;
  const HOSTS = Array.from({ length: 64 }, (_, i) => `g${String(i + 1).padStart(3, '0')}`);

  async function ask<T>(path: 'query' | 'query_range', params: Record<string, string>) {
    const url = `${HTTP}/webui/bbui/relay/prometheus/api/v1/${path}?${new URLSearchParams(params)}`;
    const res = await call(url, jdoe);
    return { status: res.status, body: (await res.json()) as T };
  }
  const read = (body: PromAnyResponse) =>
    readTrial(body, HOSTS, new Set(HOSTS), DEFAULT_ALERT_RULES);

  it('gives a value to each GPU node', async () => {
    const answer = async () => {
      const { status, body } = await ask<PromAnyResponse>('query', { query: QUERY });
      expect(status).toBe(200);
      return read(body);
    };
    // A node that another test has just restarted has no value until Prometheus reads it again.
    await expect
      .poll(async () => [...(await answer()).values.keys()].sort(), { timeout: 45_000 })
      .toEqual(HOSTS);
    expect((await answer()).label).toBe('host');
  });

  it('is refused with a reason: by Prometheus, or for several values and for a range', async () => {
    const bad = await ask<{ error: string }>('query', { query: 'max by (host (' });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toContain('parse error');
    const { name } = GPU_SERIES.gpuMemoryTemperature;
    const several = await ask<PromAnyResponse>('query', { query: name });
    expect(() => read(several.body)).toThrow(/^Several values for g\d{3}\. Keep one for each/);
    const range = await ask<PromAnyResponse>('query', { query: `${name}[5m]` });
    expect(() => read(range.body)).toThrow('This query gives a range.');
  });

  it('gives the highest of the hosts, and how many passes would have failed', async () => {
    const end = Math.floor(Date.now() / 1000);
    const past = await ask<PromQueryRangeResponse>('query_range', {
      query: trialPastQuery(QUERY, 'above', 'host', HOSTS),
      // The lab may have started a minute ago: a step of 15 s finds its points.
      start: String(end - 300),
      end: String(end),
      step: '15',
    });
    expect(past.status).toBe(200);
    const points = joinPoints([past.body], 'above');
    expect(points.length).toBeGreaterThan(0);
    for (const [, value] of points) expect(value).toBeGreaterThan(20);

    const failed = await ask<PromQueryResponse>('query', {
      query: trialFailedQuery(QUERY, 'above', 95),
    });
    expect(failed.status).toBe(200);
    expect(countFailed(failed.body, HOSTS, 'host')).toEqual(new Map());
  });
});
