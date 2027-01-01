import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import promtool from '../../lab/tests/trial.promtool.yml?raw';
import { DEFAULT_ALERT_RULES, hostOf, type HostRules } from './hostOf';
import { matches, parseMatchers } from './matchers';
import {
  alertsDayQuery,
  coverageQuery,
  GPU_INVENTORY,
  gpuNowQuery,
  gpuQuery,
  hostQuery,
  hostSeriesQuery,
  encodedLength,
  nameLots,
  servicesDayQuery,
  trialFailedQuery,
  trialPastQuery,
} from './promql';
import type { GpuMetric, HostMetric } from './range';
import { lineOf } from './thresholds';
import { mulberry32 } from '../sim/rng';
import type { GpuNowQuery } from './wire';

const hostOnly: HostRules = { labels: ['host'], bmcName: '{host}-bmc' };
// A site where only `instance` names the host.
const noLabel: HostRules = { labels: [], bmcName: '{host}-bmc' };

describe('hostQuery', () => {
  it('asks for the host by each label that can name it, and gives one series', () => {
    expect(hostQuery('cpu', 'c017', DEFAULT_ALERT_RULES)).toBe(
      'max(node_load1{host="c017"} or node_load1{host="",node="c017"} or node_load1{host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"})'
    );
  });

  it.each([
    ['cpu', 'max(node_load1{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['memory', 'max(instance:node_memory_used:percent{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['temperature', 'max(node_hwmon_temp_celsius{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
    ['powerW', 'max(ipmi_dcmi_power_consumption_watts{instance=~"c017(-bmc)?(:[0-9]+)?"})'],
  ] as [HostMetric, string][])('has one branch for %s with no label but instance', (metric, q) => {
    expect(hostQuery(metric, 'c017', noLabel)).toBe(q);
  });

  it('escapes a dot in the regex, then the backslash in the string, and in the regex only', () => {
    expect(hostQuery('cpu', 'login.a', DEFAULT_ALERT_RULES)).toBe(
      'max(node_load1{host="login.a"} or node_load1{host="",node="login.a"} or node_load1{host="",node="",instance=~"login\\\\.a(-bmc)?(:[0-9]+)?"})'
    );
  });

  it('keeps a quote and a backslash inside the string', () => {
    expect(hostQuery('cpu', String.raw`a"b\c`, hostOnly)).toBe(
      String.raw`max(node_load1{host="a\"b\\c"} or node_load1{host="",instance=~"a\"b\\\\c(-bmc)?(:[0-9]+)?"})`
    );
  });

  it('reads instance once, as a regex, when the site lists it among its labels', () => {
    const rules: HostRules = { labels: ['instance', 'host'], bmcName: '{host}-bmc' };
    expect(hostQuery('cpu', 'c017', rules)).toBe(
      'max(node_load1{instance=~"c017(-bmc)?(:[0-9]+)?"} or node_load1{instance="",host="c017"})'
    );
  });
});

describe('gpuQuery', () => {
  it('gives one series per GPU, scaled outside the union', () => {
    expect(gpuQuery('gpuUtilization', 'g042', { labels: ['host'], bmcName: 'bmc-{host}' })).toBe(
      'max by (gpu) (DCGM_FI_DEV_GPU_UTIL_RATIO{host="g042"} or DCGM_FI_DEV_GPU_UTIL_RATIO{host="",instance=~"(g042|bmc-g042)(:[0-9]+)?"}) * 100'
    );
  });

  it.each([
    ['gpuTemperature', 'DCGM_FI_DEV_GPU_TEMP_CELSIUS', ''],
    ['gpuMemoryTemperature', 'DCGM_FI_DEV_MEMORY_TEMP_CELSIUS', ''],
    ['gpuUtilization', 'DCGM_FI_DEV_GPU_UTIL_RATIO', ' * 100'],
    ['gpuMemoryUsed', 'DCGM_FI_DEV_FB_USED_BYTES', ''],
    ['gpuPowerW', 'DCGM_FI_DEV_BOARD_POWER_WATTS', ''],
    ['gpuSmClock', 'DCGM_FI_DEV_SM_CLOCK_HERTZ', ' / 1e6'],
  ] as [GpuMetric, string, string][])('asks %s of %s', (metric, name, scale) => {
    expect(gpuQuery(metric, 'g042', noLabel)).toBe(
      `max by (gpu) (${name}{instance=~"g042(-bmc)?(:[0-9]+)?"})${scale}`
    );
  });
});

describe('gpuNowQuery', () => {
  it('joins the series of a counter before it takes the increase, over the range', () => {
    expect(gpuNowQuery('energy', 'g042', hostOnly, 1_800_000)).toBe(
      'increase((max by (gpu, modelName, pci_bus_id) (DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="g042"} or DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL{host="",instance=~"g042(-bmc)?(:[0-9]+)?"}))[1800s:]) / 3.6e6'
    );
  });

  const by = 'max by (gpu, modelName, pci_bus_id)';
  const g042 = '{instance=~"g042(-bmc)?(:[0-9]+)?"}';
  it.each([
    ['temperature', `${by} (DCGM_FI_DEV_GPU_TEMP_CELSIUS${g042})`],
    ['memoryTemperature', `${by} (DCGM_FI_DEV_MEMORY_TEMP_CELSIUS${g042})`],
    ['utilization', `${by} (DCGM_FI_DEV_GPU_UTIL_RATIO${g042}) * 100`],
    ['memoryUsed', `${by} (DCGM_FI_DEV_FB_USED_BYTES${g042})`],
    ['memoryCapacity', `${by} (DCGM_FI_DEV_FB_CAPACITY_BYTES${g042})`],
    ['power', `${by} (DCGM_FI_DEV_BOARD_POWER_WATTS${g042})`],
    ['smClock', `${by} (DCGM_FI_DEV_SM_CLOCK_HERTZ${g042}) / 1e6`],
    ['xid', `${by} (DCGM_FI_DEV_XID_ERROR${g042})`],
    ['pcieReplays', `increase((${by} (DCGM_FI_DEV_PCIE_REPLAY_TOTAL${g042}))[21600s:])`],
    ['energy', `increase((${by} (DCGM_FI_DEV_GPU_ENERGY_JOULES_TOTAL${g042}))[21600s:]) / 3.6e6`],
  ] as [GpuNowQuery, string][])('asks %s with the labels the table reads', (q, asked) => {
    expect(gpuNowQuery(q, 'g042', noLabel, 6 * 3_600_000)).toBe(asked);
  });
});

describe('coverageQuery', () => {
  const lineFrom = (measure: string) =>
    lineOf({
      name: 'HostOutOfMemory',
      severity: 'warning',
      query: `${measure} < 10`,
      forMs: 300_000,
      keepFiringMs: 0,
      evaluated: true,
      error: null,
      condition: { measure, op: '<', value: 10 },
      ignored: false,
    })!;
  const AVAILABLE = 'instance:node_memory_available:percent';

  it("asks for a sample over the range, by the rule's matchers and each label of the host", () => {
    const line = lineFrom(`${AVAILABLE}{job!~"fn_(compute|gpu)_node_exporter"}`);
    expect(coverageQuery(line, 'login.a', DEFAULT_ALERT_RULES, 1_800_000)).toBe(
      'count(present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="login.a"}[1800s])' +
        ' or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="",node="login.a"}[1800s])' +
        ' or present_over_time(instance:node_memory_available:percent{job!~"fn_(compute|gpu)_node_exporter",host="",node="",instance=~"login\\\\.a(-bmc)?(:[0-9]+)?"}[1800s]))'
    );
  });

  it.each([AVAILABLE, `${AVAILABLE}{}`])(
    'has the host alone for %s, with no matcher',
    (measure) => {
      expect(coverageQuery(lineFrom(measure), 'mg1', hostOnly, 60_000)).toBe(
        `count(present_over_time(${AVAILABLE}{host="mg1"}[60s]) or present_over_time(${AVAILABLE}{host="",instance=~"mg1(-bmc)?(:[0-9]+)?"}[60s]))`
      );
    }
  );

  it('escapes again a quote and a backslash of the rule', () => {
    const line = lineFrom(String.raw`${AVAILABLE}{dc="a\"b\\c"}`);
    expect(line.matchers).toEqual([{ name: 'dc', op: '=', value: String.raw`a"b\c` }]);
    expect(coverageQuery(line, 'mg1', noLabel, 60_000)).toBe(
      String.raw`count(present_over_time(${AVAILABLE}{dc="a\"b\\c",instance=~"mg1(-bmc)?(:[0-9]+)?"}[60s]))`
    );
  });
});

describe('GPU_INVENTORY', () => {
  it('asks for the GPUs of every host over 7 days', () => {
    expect(GPU_INVENTORY).toBe('last_over_time(DCGM_FI_DEV_GPU_TEMP_CELSIUS[7d])');
  });
});

describe('hostSeriesQuery', () => {
  it('is the same union, without the name of a metric', () => {
    expect(hostSeriesQuery('c017', DEFAULT_ALERT_RULES)).toBe(
      '{host="c017"} or {host="",node="c017"} or {host="",node="",instance=~"c017(-bmc)?(:[0-9]+)?"}'
    );
    expect(hostSeriesQuery('login.a', noLabel)).toBe(
      String.raw`{instance=~"login\\.a(-bmc)?(:[0-9]+)?"}`
    );
  });
});

describe('the series a query picks', () => {
  // The query itself, evaluated: how many of its selectors match the labels.
  const branchesOn = (host: string, rules: HostRules, labels: Record<string, string>) =>
    hostSeriesQuery(host, rules)
      .split(' or ')
      .filter((selector) => matches(parseMatchers(selector.slice(1, -1))!, labels)).length;

  it('are not of the machine that measures another host', () => {
    // The ipmi exporter on mg1, which names the host it reads. A chart of mg1 would show its power.
    const labels = { host: 'c017', instance: 'mg1:9290' };
    expect(branchesOn('c017', DEFAULT_ALERT_RULES, labels)).toBe(1);
    expect(branchesOn('mg1', DEFAULT_ALERT_RULES, labels)).toBe(0);
  });

  it('are the ones hostOf reads as the host, each by one branch', () => {
    const hosts = ['c017', 'c018', 'mg1', 'login.a'];
    const values = [undefined, '', ...hosts];
    const instances = [
      undefined,
      'mg1:9290',
      'c017-bmc',
      'bmc-c018:9290',
      'login.a:9100',
      'loginxa',
    ];
    const sites: HostRules[] = [
      DEFAULT_ALERT_RULES,
      noLabel,
      { labels: ['node', 'host'], bmcName: 'bmc-{host}' },
      { labels: ['instance', 'host'], bmcName: '{host}-bmc' },
    ];
    for (const rules of sites) {
      for (const host of values) {
        for (const node of values) {
          for (const instance of instances) {
            const labels = Object.fromEntries(
              Object.entries({ host, node, instance }).filter(([, value]) => value !== undefined)
            ) as Record<string, string>;
            const about = hostOf(labels, rules, new Set(hosts));
            for (const name of hosts) {
              const said = `${name} with ${rules.labels.join()} on ${JSON.stringify(labels)}`;
              expect(branchesOn(name, rules, labels), said).toBe(name === about ? 1 : 0);
            }
          }
        }
      }
    }
  });
});

describe('alertsDayQuery', () => {
  const RAN = ' or 0 * count(present_over_time(prometheus_build_info[1h]))';

  it('leaves out the alerts that the site ignores', () => {
    expect(alertsDayQuery(parseMatchers('alertname="Watchdog"'))).toBe(
      `count by (severity) (present_over_time(ALERTS{alertstate="firing"}[1h]) unless present_over_time(ALERTS{alertname="Watchdog"}[1h]))${RAN}`
    );
    expect(alertsDayQuery(parseMatchers('alertname=~"Dead.+", team="ops"'))).toContain(
      'unless present_over_time(ALERTS{alertname=~"Dead.+", team="ops"}[1h]))'
    );
  });

  it('counts them all when it ignores none', () => {
    expect(alertsDayQuery(null)).toBe(
      `count by (severity) (present_over_time(ALERTS{alertstate="firing"}[1h]))${RAN}`
    );
  });
});

describe('servicesDayQuery', () => {
  it('asks for every job at once, each by its worst sample of the half hour', () => {
    expect(servicesDayQuery(['alertmanager', 'prometheus_master'])).toBe(
      'min by (job) (min_over_time(up{job=~"alertmanager|prometheus_master"}[30m]))'
    );
  });

  it('takes each name as it is written, in a regex and in a string', () => {
    expect(servicesDayQuery(['loki.main', 'a"b', 'c\\d', 'x|y'])).toBe(
      String.raw`min by (job) (min_over_time(up{job=~"loki\\.main|a\"b|c\\\\d|x\\|y"}[30m]))`
    );
  });
});

describe('the queries of a trial', () => {
  it('keeps the highest or the lowest of the hosts chosen', () => {
    expect(trialPastQuery('node_load1', 'above', 'host', ['g001', 'g002'])).toBe(
      'max(label_replace((node_load1\n), "bbui_in", "1", "host", "g00[12]") and on (bbui_in) label_replace(vector(1), "bbui_in", "1", "", ""))'
    );
    expect(trialPastQuery('node_load1', 'below', 'host', ['g001'])).toMatch(/^min\(/);
  });

  it('counts the passes on the side that fails', () => {
    expect(trialFailedQuery('node_load1', 'above', 95)).toBe(
      'count_over_time(label_replace((node_load1\n) > 95, "bbui_name", "$1", "__name__", "(.*)")[7d:30m])'
    );
    expect(trialFailedQuery('node_load1', 'below', -0.5)).toBe(
      'count_over_time(label_replace((node_load1\n) < -0.5, "bbui_name", "$1", "__name__", "(.*)")[7d:30m])'
    );
  });

  it('closes the query after a comment, on the next line', () => {
    expect(trialPastQuery('foo # note', 'above', 'host', ['g001'])).toContain('(foo # note\n),');
    expect(trialFailedQuery('foo # note', 'above', 1)).toContain('(foo # note\n) >');
  });

  it('escapes a name for the regex, then for the string', () => {
    expect(trialPastQuery('x', 'above', 'host', ['c001.a'])).toContain(
      String.raw`"host", "c001\\.a")`
    );
  });

  it('takes a port after the names of instance', () => {
    expect(trialPastQuery('x', 'above', 'instance', ['g001', 'g002'])).toContain(
      '"instance", "g00[12](:[0-9]+)?")'
    );
  });
});

it('the queries of a trial are the ones that promtool tests (lab/tests/trial.promtool.yml)', () => {
  const file = parse(promtool) as { tests: { promql_expr_test: { expr: string }[] }[] };
  const GPUS = 'max by (host) (gpu_temp)';
  expect(file.tests.flatMap((t) => t.promql_expr_test.map(({ expr }) => expr))).toEqual([
    trialPastQuery(GPUS, 'above', 'host', ['g001', 'g002']),
    trialPastQuery('gpu_temp # of each GPU', 'below', 'host', ['g001', 'g002']),
    trialPastQuery('node_temp', 'above', 'instance', ['g001', 'g002']),
    trialPastQuery(GPUS, 'above', 'host', ['g003', 'x1']),
    trialFailedQuery(GPUS, 'above', 95),
    trialFailedQuery(GPUS, 'below', 10),
    trialFailedQuery('new_temp or old_temp', 'above', 95),
  ]);
});

it('measures a query as an address holds it', () => {
  expect(encodedLength('up')).toBe(2);
  expect(encodedLength('""')).toBe(6);
  expect(encodedLength('é')).toBe(6);
});

describe('nameLots', () => {
  it('asks for the nodes of a large cluster at once, and for none at all with none', () => {
    const names = Array.from({ length: 10_000 }, (_, i) => `c${String(i + 1).padStart(5, '0')}`);
    expect(nameLots(names, 'host')).toEqual([names]);
    expect(nameLots([], 'host')).toEqual([]);
  });

  // Each one takes three characters of an address.
  const LONGEST = '"'.repeat(1000);
  const longestAddress = (lots: string[][], label: string) =>
    Math.max(
      ...lots.map((lot) => {
        const query = trialPastQuery(LONGEST, 'above', label, lot);
        const times = { start: '1798005600', end: '1798610400', step: '1800' };
        const params = new URLSearchParams({ query, ...times });
        return `/webui/bbui/relay/prometheus/api/v1/query_range?${params}`.length;
      })
    );

  it.each(['host', 'instance'])(
    'cuts 488 names with nothing in common by %s so that each address stays short enough',
    (label) => {
      const random = mulberry32(1);
      const letters = () =>
        String.fromCharCode(...Array.from({ length: 39 }, () => 97 + random() * 26));
      const names = Array.from({ length: 488 }, letters).sort();
      const lots = nameLots(names, label);
      expect(lots.flat()).toEqual(names);
      expect(lots.length).toBeGreaterThan(5);
      expect(lots.length).toBeLessThan(17);
      expect(longestAddress(lots, label)).toBeLessThan(8000);
    }
  );

  // Brackets and bars, few letters: each of them takes three characters of an address.
  it('counts what a regex takes in an address, not its own length', () => {
    const random = mulberry32(7);
    const names = Array.from({ length: 4000 }, (_, i) => `c${String(i + 1).padStart(5, '0')}`);
    const half = names.filter(() => random() < 0.5);
    const lots = nameLots(half, 'instance');
    expect(lots.flat()).toEqual(half);
    expect(longestAddress(lots, 'instance')).toBeLessThan(8000);
  });
});
