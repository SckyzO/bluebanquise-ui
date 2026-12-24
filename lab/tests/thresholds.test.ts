import { beforeAll, describe, expect, it } from 'vitest';
import { LIVE_DEFAULTS, validateConfig } from '../../src/config';
import type { HostRules } from '../../src/data/hostOf';
import type { AlertRule } from '../../src/data/model';
import { fromRules } from '../../src/data/normalize';
import { coverageQuery } from '../../src/data/promql';
import { lineOf, type RuleLine } from '../../src/data/thresholds';
import type { PromQueryResponse, PromRulesResponse } from '../../src/data/wire';
import { call, HTTP, PASSWORDS, promRules } from './lab';

// The thresholds of a host's charts, from the production rules as the real Prometheus writes them,
// and the question of which rules cover a host, answered by it. All of it through Apache and the
// relay, as a viewer.

const akim = { user: 'akim', password: PASSWORDS.akim };
// The host page's default range.
const RANGE_MS = 1_800_000;

// The lab has just started: a few scrapes and evaluations give every series.
const POLL = { timeout: 60_000, interval: 2_000 };
// The poll, and the calls around it: more than Vitest's 60 s a test.
const POLL_TIMEOUT = 90_000;

async function get<T>(path: string): Promise<T> {
  const res = await call(`${HTTP}/webui/bbui/${path}`, akim);
  if (res.status !== 200) throw new Error(`${path}: ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
}

let hosts: HostRules;
let rules: AlertRule[];
let lines: RuleLine[];
beforeAll(async () => {
  hosts = validateConfig(await get('config.json'), LIVE_DEFAULTS).config.hosts;
  rules = fromRules(
    await get<PromRulesResponse>('relay/prometheus/api/v1/rules?type=alert&exclude_alerts=true')
  );
  lines = rules.flatMap((rule) => lineOf(rule) ?? []);
});

/** Whether Prometheus has a sample of the host for the line's selector, read as the live source does. */
async function covers(line: RuleLine, host: string): Promise<boolean> {
  const query = coverageQuery(line, host, hosts, RANGE_MS);
  const time = String(Date.now() / 1000);
  const answer = await get<PromQueryResponse>(
    `relay/prometheus/api/v1/query?${new URLSearchParams({ query, time })}`
  );
  return answer.data.result.length > 0;
}

describe('the alert rules of the lab', () => {
  it('are all read', async () => {
    const asked = (await promRules()).groups.flatMap((group) => group.rules);
    expect(rules.map(({ name }) => name)).toEqual(
      asked.filter(({ type }) => type === 'alerting').map(({ name }) => name)
    );
  });

  it('draw 90 and 95 on Memory used, 75 and 85 on Temperature, and nothing else', () => {
    expect(lines.map((l) => [l.rule.name, l.metric, l.severity, l.at])).toEqual([
      ['HostPhysicalComponentTooHot', 'temperature', 'warning', 75],
      ['HostPhysicalComponentTooHot', 'temperature', 'critical', 85],
      ['HostOutOfMemory', 'memory', 'warning', 90],
      ['HostOutOfMemory', 'memory', 'critical', 95],
    ]);
  });
});

describe('the coverage query', () => {
  // c020's target has no `host` label in the lab tests: `instance` alone names it.
  it.each(['mg1', 'c017', 'c020'])(
    'says that the four lines cover %s',
    async (host) => {
      await expect
        .poll(() => Promise.all(lines.map((line) => covers(line, host))), POLL)
        .toEqual([true, true, true, true]);
    },
    POLL_TIMEOUT
  );

  it(
    'leaves out a compute node that the matchers of the rule leave out',
    async () => {
      const line = lines.find(({ metric }) => metric === 'memory')!;
      const noCompute: RuleLine = {
        ...line,
        matchers: [...line.matchers, { name: 'job', op: '!~', value: 'fn_compute_node_exporter' }],
      };
      // Prometheus starts empty: only a sample of c017 makes its absence below mean something.
      await expect.poll(() => covers(line, 'c017'), POLL).toBe(true);
      await expect.poll(() => covers(noCompute, 'mg1'), POLL).toBe(true);
      expect(await covers(noCompute, 'c017')).toBe(false);
    },
    // Two polls.
    2 * POLL_TIMEOUT
  );
});
