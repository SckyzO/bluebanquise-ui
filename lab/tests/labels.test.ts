import { beforeAll, describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS, validateConfig, type LoadedConfig } from '../../src/config';
import { hostOf } from '../../src/data/hostOf';
import { fromFederator, fromGpuInventory } from '../../src/data/normalize';
import { GPU_INVENTORY, gpuNowQuery, hostQuery } from '../../src/data/promql';
import { DEFAULT_GROUP_PREFIXES } from '../../src/data/racks';
import type { HostMetric } from '../../src/data/range';
import {
  GPU_NOW_QUERIES,
  type FederatorHosts,
  type PromAlertsResponse,
  type PromQueryResponse,
} from '../../src/data/wire';
import { call, HTTP, PASSWORDS, promRules, query } from './lab';

// The questions BBUI's pages ask, answered by the real Prometheus on the exporters' labels, through
// Apache and the relay. In the lab tests c020's node target and c200's BMC target have no `host`
// label (lab/render/prometheus.ts): `instance` alone names them, as on a site of today.

const BBUI = `${HTTP}/webui/bbui/`;
const akim = { user: 'akim', password: PASSWORDS.akim };
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

// Two scrapes and two evaluations are enough for every question, and the lab has just started.
const POLL = { timeout: 60_000, interval: 2_000 };
// The poll, and the calls around it: more than Vitest's 60 s a test.
const POLL_TIMEOUT = 90_000;

let site: LoadedConfig;
beforeAll(async () => {
  const res = await call(`${BBUI}config.json`, jdoe);
  site = validateConfig(await res.json(), LIVE_DEFAULTS);
});

/** What Prometheus gives an operator through the relay. */
async function ask(expression: string): Promise<PromQueryResponse['data']['result']> {
  const params = new URLSearchParams({ query: expression });
  const res = await call(`${BBUI}relay/prometheus/api/v1/query?${params}`, jdoe);
  if (res.status !== 200) throw new Error(`${expression}: ${res.status} ${await res.text()}`);
  return ((await res.json()) as PromQueryResponse).data.result;
}

describe("the lab's configuration", () => {
  it('is read with no warning, and names the alerts of its rules', async () => {
    expect(site.warning).toBeNull();
    expect(site.config.alerts.hostDown).toEqual([
      { name: 'alertname', op: '=~', value: 'HostInstanceDown|DemoHostDown' },
      { name: 'job', op: '=~', value: '.+_node_exporter' },
    ]);
    const { clusterWide } = site.config.alerts;
    expect(clusterWide).toHaveLength(6);
    // Asked of Prometheus itself: the relay does not open this path.
    const rules = (await promRules()).groups.flatMap((group) => group.rules);
    const alerts = rules.filter(({ type }) => type === 'alerting').map(({ name }) => name);
    expect(clusterWide.filter((name) => !alerts.includes(name))).toEqual([]);
  });
});

describe('the series of a host', () => {
  it('has two targets with no host label', async () => {
    const bare = await query('up{instance=~"c020:9100|c200-bmc", host=""}');
    expect(bare.map(({ metric }) => metric.instance).sort()).toEqual(['c020:9100', 'c200-bmc']);
  });

  it.each<[HostMetric, string]>([
    ['cpu', 'c017'],
    ['memory', 'c017'],
    ['temperature', 'c017'],
    ['powerW', 'c017'],
    ['cpu', 'c020'],
    ['powerW', 'c200'],
  ])(
    'gives one value of %s for %s',
    async (metric, host) => {
      const expression = hostQuery(metric, host, site.config.hosts);
      await expect
        .poll(async () => (await ask(expression)).map(({ value }) => Number(value[1]) >= 0), POLL)
        .toEqual([true]);
    },
    POLL_TIMEOUT
  );

  it.each(GPU_NOW_QUERIES)(
    'gives %s for the four GPUs of g042, each with its model',
    async (q) => {
      const expression = gpuNowQuery(q, 'g042', site.config.hosts, 300_000);
      await expect
        .poll(
          async () =>
            (await ask(expression))
              .map(({ metric }) => [metric.gpu, metric.modelName !== undefined])
              .sort(),
          POLL
        )
        .toEqual(['0', '1', '2', '3'].map((gpu) => [gpu, true]));
    },
    POLL_TIMEOUT
  );

  it('gives the 256 GPUs of the 64 hosts that have some', async () => {
    const answer = await ask(GPU_INVENTORY);
    expect(answer).toHaveLength(256);
    const data = {
      status: 'success' as const,
      data: { resultType: 'vector' as const, result: answer },
    };
    const models = [...fromGpuInventory(data, site.config.hosts, null).values()];
    expect(models).toHaveLength(64);
    expect(models.every((list) => list.length === 4 && !list.includes(''))).toBe(true);
  });

  it('names the same 488 hosts as the federator', async () => {
    const res = await call(`${HTTP}/webui/cluster/api/hosts`, akim);
    const listed = fromFederator((await res.json()) as FederatorHosts, DEFAULT_GROUP_PREFIXES).map(
      ({ name }) => name
    );
    expect(listed).toHaveLength(488);
    const up = await ask('up{host!=""}');
    const named = new Set(up.map(({ metric }) => hostOf(metric, site.config.hosts, null)));
    expect([...named].sort()).toEqual(listed.sort());
  });
});

describe("the relay's answers through Apache", () => {
  const ALERTS = `${BBUI}relay/prometheus/api/v1/alerts`;

  // fetch asks for gzip by itself, and decompresses the body.
  it('come compressed, and parse', async () => {
    const res = await call(ALERTS, akim);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBe('gzip');
    const { data } = (await res.json()) as PromAlertsResponse;
    expect(Array.isArray(data.alerts)).toBe(true);
  });

  it('come as they are for a reader that takes no compression', async () => {
    const res = await call(ALERTS, { ...akim, headers: { 'Accept-Encoding': 'identity' } });
    expect(res.status).toBe(200);
    expect(res.headers.get('content-encoding')).toBeNull();
    const { status } = (await res.json()) as PromAlertsResponse;
    expect(status).toBe('success');
  });

  it('are the only ones Apache compresses', async () => {
    for (const url of [`${BBUI}api/v1/me`, `${HTTP}/webui/supervision/api/summary`]) {
      const res = await call(url, akim);
      expect(res.status, url).toBe(200);
      expect(res.headers.get('content-encoding'), url).toBeNull();
    }
  });
});
