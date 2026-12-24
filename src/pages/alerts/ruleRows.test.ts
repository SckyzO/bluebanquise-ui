import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Alert, AlertRule, RuleAlert } from '../../data/model';
import { fromRules } from '../../data/normalize/rules';
import { ruleAlertsKnown } from '../../data/thresholds';
import type { PromAlertingRule } from '../../data/wire';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { delayText, filterRows, ruleRows, type RuleRow } from './ruleRows';

const NOW = Date.UTC(2026, 11, 24, 12);
/** For the minutes of a whole cluster, on a busy machine. */
const CLUSTER_RUN_TIMEOUT = 30_000;

const AVAILABLE = 'instance:node_memory_available:percent';
const WARNING = { severity: 'warning' };
const CRITICAL = { severity: 'critical' };

/** The rules as Prometheus gives them, `for` 5 min and not held. */
const rulesOf = (...list: Partial<PromAlertingRule>[]): AlertRule[] =>
  fromRules({
    status: 'success',
    data: {
      groups: [
        {
          name: 'node',
          file: 'node.yml',
          rules: list.map((over) => ({
            type: 'alerting',
            name: 'HostOutOfMemory',
            query: `${AVAILABLE} < 10`,
            duration: 300,
            keepFiringFor: 0,
            labels: WARNING,
            annotations: {},
            health: 'ok',
            ...over,
          })),
        },
      ],
    },
  });
const MEMORY = rulesOf({ query: `${AVAILABLE} < 5`, labels: CRITICAL }, {});

/** An alert as Prometheus holds it. Its labels only count when it has no host. */
const alert = (over: Partial<RuleAlert> = {}): RuleAlert => ({
  name: 'HostOutOfMemory',
  severity: 'warning',
  host: 'mg1',
  state: 'firing',
  activeAt: NOW,
  keepFiringSince: null,
  ignored: false,
  labels: {},
  ...over,
});
/** The same, as Alertmanager has it. */
const am = (state: Alert['state'], over: Partial<Alert> = {}): Alert => ({
  fp: 'a-1',
  name: 'HostOutOfMemory',
  severity: 'warning',
  host: 'mg1',
  summary: '',
  since: NOW,
  state,
  labels: {},
  ...over,
});

const only = (rows: RuleRow[]): RuleRow => {
  expect(rows).toHaveLength(1);
  return rows[0];
};
const rowOf = (...list: Partial<PromAlertingRule>[]) =>
  only(ruleRows(rulesOf(...list), [], [], true));
const nowOf = (ruleAlerts: RuleAlert[], alerts: Alert[] = [], known = true, rules = MEMORY) =>
  only(ruleRows(rules, ruleAlerts, alerts, known)).now;

describe('ruleRows', () => {
  it('makes one row of the severities of a name, the warning first', () => {
    expect(ruleRows(MEMORY, [], [], true)).toEqual([
      {
        name: 'HostOutOfMemory',
        conditions: [
          { severity: 'warning', text: '< 10', forMs: 300_000, keepFiringMs: 0 },
          { severity: 'critical', text: '< 5', forMs: 300_000, keepFiringMs: 0 },
        ],
        measures: [AVAILABLE],
        chart: 'Memory used',
        now: { kind: 'quiet' },
        firing: null,
      },
    ]);
  });

  it('gives the worst severity that fires, apart from what the row says', () => {
    const rules = rulesOf({ health: 'err' }, { labels: CRITICAL });
    const firingOf = (ruleAlerts: RuleAlert[], alerts: Alert[] = [], known = true) => {
      const { now, firing } = only(ruleRows(rules, ruleAlerts, alerts, known));
      expect(now.kind).toBe('error');
      return firing;
    };
    const both = [alert(), alert({ severity: 'critical' })];
    expect(firingOf(both)).toBe('critical');
    expect(firingOf(both, [], false)).toBe('critical');
    expect(firingOf(both, [am('silenced', { severity: 'critical' })])).toBe('warning');
    expect(firingOf([alert()], [am('silenced')])).toBeNull();
    expect(firingOf([alert({ state: 'pending' }), alert({ ignored: true })])).toBeNull();
  });

  it('keeps both rules of a name and severity, with their two measures', () => {
    const [login, storage] = [`${AVAILABLE}{job="login"}`, `${AVAILABLE}{job="storage"}`];
    const row = rowOf({ query: `${login} < 10` }, { query: `${storage} < 20` });
    expect(row.conditions.map((c) => [c.severity, c.text])).toEqual([
      ['warning', '< 10'],
      ['warning', '< 20'],
    ]);
    expect(row.measures).toEqual([login, storage]);
  });

  it('gives the whole expression of a rule that is not in the simple form', () => {
    const query = 'changes(up[30m]) > 4 and (time() - node_boot_time_seconds > 600)';
    const row = rowOf({ name: 'HostInstanceFlapping', query });
    expect(row.conditions.map((c) => c.text)).toEqual([null]);
    expect(row.measures).toEqual([query]);
    expect(row.chart).toBeNull();
  });

  it('names the chart of the temperature, and none for a rule that draws no line', () => {
    expect(rowOf({ query: 'node_hwmon_temp_celsius > 75' }).chart).toBe('Temperature');
    expect(rowOf({ query: 'ipmi_up == 0' }).chart).toBeNull();
  });

  describe('says of a rule now', () => {
    it('the hosts it fires on, each once, in order', () => {
      const ruleAlerts = ['c10', 'c2', 'c10'].map((host) => alert({ host }));
      expect(nowOf(ruleAlerts)).toEqual({ kind: 'firing', count: 2, hosts: ['c2', 'c10'] });
    });

    it('a host of two severities once', () => {
      const ruleAlerts = [alert(), alert({ severity: 'critical' })];
      expect(nowOf(ruleAlerts)).toEqual({ kind: 'firing', count: 1, hosts: ['mg1'] });
    });

    it('each alert with no host', () => {
      const cluster = alert({ host: null });
      expect(nowOf([cluster])).toEqual({ kind: 'firing', count: 1, hosts: [] });
      expect(nowOf([cluster, alert()])).toEqual({ kind: 'firing', count: 2, hosts: ['mg1'] });
    });

    describe('of alerts with no host, told apart by their labels', () => {
      const pdu = (device: string) => ({ alertname: 'HostOutOfMemory', device });
      const there = (state: Alert['state'], labels: Record<string, string>) =>
        // With the external label that Prometheus adds on the way.
        am(state, { host: null, labels: { ...labels, cluster: 'atlas' } });
      const two = [pdu('pdu1'), pdu('pdu2')].map((labels) => alert({ host: null, labels }));

      it('one that Alertmanager does not have yet fires beside a silenced one', () => {
        const alerts = [there('silenced', pdu('pdu1'))];
        expect(nowOf(two, alerts)).toEqual({ kind: 'firing', count: 1, hosts: [] });
      });

      it('one that notifies does not make the silenced one fire', () => {
        const alerts = [there('silenced', pdu('pdu1')), there('firing', pdu('pdu2'))];
        expect(nowOf(two, alerts)).toEqual({ kind: 'firing', count: 1, hosts: [] });
        expect(nowOf(two.slice(0, 1), alerts)).toEqual({ kind: 'silenced', count: 1, hosts: [] });
      });

      it('one that has a part of the labels of another is not taken for it', () => {
        const part = { alertname: 'HostOutOfMemory' };
        const alerts = [there('silenced', pdu('pdu1')), there('inhibited', part)];
        const found = nowOf([alert({ host: null, labels: part })], alerts);
        expect(found).toEqual({ kind: 'inhibited', count: 1, hosts: [] });
      });

      it('one whose twin was read with a host is silenced with it', () => {
        const alerts = [{ ...there('silenced', pdu('pdu1')), host: 'pdu1' }];
        expect(nowOf(two.slice(0, 1), alerts)).toMatchObject({ kind: 'silenced' });
      });

      it('one with no severity is not the silenced critical of its name', () => {
        const rules = rulesOf({ labels: {} }, { labels: CRITICAL });
        const plain = { alertname: 'HostOutOfMemory' };
        const alerts = [{ ...there('silenced', { ...plain, ...CRITICAL }), ...CRITICAL } as Alert];
        const found = nowOf([alert({ host: null, labels: plain })], alerts, true, rules);
        expect(found).toEqual({ kind: 'firing', count: 1, hosts: [] });
      });

      it('a silenced one that the list still shows as pending is silenced', () => {
        const labels = pdu('pdu1');
        const alerts = [am('pending', { host: null, labels }), there('silenced', labels)];
        expect(nowOf(two.slice(0, 1), alerts)).toMatchObject({ kind: 'silenced' });
      });
    });

    it('that it fires, before Alertmanager has it', () => {
      expect(nowOf([alert()], [])).toMatchObject({ kind: 'firing', count: 1 });
    });

    it.each(['silenced', 'inhibited'] as const)('that it is %s', (state) => {
      expect(nowOf([alert()], [am(state)])).toEqual({ kind: state, count: 1, hosts: ['mg1'] });
    });

    it('the first of firing, pending, silenced and inhibited, and counts that one alone', () => {
      const on = (host: string, state: RuleAlert['state'] = 'firing') => alert({ host, state });
      const alerts = [am('silenced', { host: 'c3' }), am('inhibited', { host: 'c4' })];
      const all = [on('c1'), on('c2', 'pending'), on('c3'), on('c4')];
      const said = [0, 1, 2, 3].map((from) => nowOf(all.slice(from), alerts));
      expect(said).toEqual([
        { kind: 'firing', count: 1, hosts: ['c1'] },
        { kind: 'pending', count: 1, hosts: ['c2'] },
        { kind: 'silenced', count: 1, hosts: ['c3'] },
        { kind: 'inhibited', count: 1, hosts: ['c4'] },
      ]);
    });

    it('the error of one of its rules, even while the other fires', () => {
      const rules = rulesOf({}, { labels: CRITICAL, health: 'err', lastError: 'many-to-many' });
      const error = { kind: 'error', message: 'many-to-many' };
      expect(nowOf([alert()], [am('firing')], true, rules)).toEqual(error);
    });

    it('nothing sure without the alerts of Prometheus, but for those it had', () => {
      expect(nowOf([], [], false)).toEqual({ kind: 'unknown' });
      expect(nowOf([alert()], [], false)).toMatchObject({ kind: 'firing', count: 1 });
    });

    it('nothing sure while Prometheus has not evaluated one of its rules yet', () => {
      const rules = rulesOf({}, { labels: CRITICAL, health: 'unknown' });
      expect(nowOf([], [], true, rules)).toEqual({ kind: 'unknown' });
      expect(nowOf([alert()], [], true, rules)).toMatchObject({ kind: 'firing', count: 1 });
      const ignored = rules.map((r) => ({ ...r, ignored: true }));
      expect(nowOf([], [], true, ignored)).toEqual({ kind: 'ignored' });
    });

    it('that the site ignores it, by an alert or by the rules', () => {
      const flagged = alert({ ignored: true });
      expect(nowOf([flagged])).toEqual({ kind: 'ignored' });
      expect(nowOf([{ ...flagged, state: 'pending' }])).toEqual({ kind: 'ignored' });
      const all = MEMORY.map((r) => ({ ...r, ignored: true }));
      expect(nowOf([], [], true, all)).toEqual({ kind: 'ignored' });
      expect(nowOf([], [], false, all)).toEqual({ kind: 'ignored' });
      // The other severity can still alert.
      expect(nowOf([], [], true, [all[0], MEMORY[1]])).toEqual({ kind: 'quiet' });
    });

    it('nothing sure of an old answer that had ignored alerts, unless the rules are ignored', () => {
      const old = [alert({ ignored: true })];
      expect(nowOf(old, [], false)).toEqual({ kind: 'unknown' });
      const [critical, warning] = MEMORY.map((r) => ({ ...r, ignored: true }));
      expect(nowOf(old, [], false, [critical, MEMORY[1]])).toEqual({ kind: 'unknown' });
      expect(nowOf(old, [], false, [critical, warning])).toEqual({ kind: 'ignored' });
    });

    it('nothing of an ignored alert beside one that is not', () => {
      const ruleAlerts = [alert({ ignored: true, host: 'c1' }), alert({ state: 'pending' })];
      expect(nowOf(ruleAlerts)).toEqual({ kind: 'pending', count: 1, hosts: ['mg1'] });
    });
  });

  it('puts what fires first, by the worst severity that fires, then what needs a look, then the rest', () => {
    const both = (name: string) => [{ name }, { name, labels: CRITICAL }];
    const rules = rulesOf(
      { name: 'AQuiet' },
      { name: 'BUnknown', health: 'unknown' },
      { name: 'CIgnored' },
      { name: 'DQuiet' },
      ...['FiresWarning', 'AlsoWarning', 'FiresCritical'].flatMap(both),
      ...['Inhibited', 'Silenced', 'Pending', 'AlsoPending'].flatMap(both),
      { name: 'Broken', health: 'err' },
      { name: 'BrokenQuiet', health: 'err' },
      { name: 'FiresInfo', labels: { severity: 'info' } }
    );
    const ruleAlerts = [
      alert({ name: 'FiresInfo', severity: 'info' }),
      alert({ name: 'FiresWarning' }),
      // Its critical alert is silenced: only the warning counts.
      alert({ name: 'AlsoWarning' }),
      alert({ name: 'AlsoWarning', severity: 'critical' }),
      alert({ name: 'FiresCritical', severity: 'critical' }),
      // By name, whatever the severity.
      alert({ name: 'Pending', severity: 'critical', state: 'pending' }),
      alert({ name: 'AlsoPending', state: 'pending' }),
      alert({ name: 'Silenced' }),
      alert({ name: 'Inhibited' }),
      alert({ name: 'CIgnored', ignored: true }),
      // Its rule is in error now, and it still fires.
      alert({ name: 'Broken', severity: 'critical' }),
    ];
    const alerts = [
      am('silenced', { name: 'AlsoWarning', severity: 'critical' }),
      am('silenced', { name: 'Silenced' }),
      am('inhibited', { name: 'Inhibited' }),
    ];
    expect(ruleRows(rules, ruleAlerts, alerts, true).map((r) => r.name)).toEqual([
      'Broken',
      'FiresCritical',
      'AlsoWarning',
      'FiresWarning',
      'FiresInfo',
      'BrokenQuiet',
      'AlsoPending',
      'Pending',
      'Silenced',
      'Inhibited',
      'AQuiet',
      'BUnknown',
      'CIgnored',
      'DQuiet',
    ]);
  });
});

describe('delayText', () => {
  /** A row whose warning and critical wait, and are held, for these seconds. */
  const row = (warning: number, critical: number) =>
    rowOf(
      { duration: warning, keepFiringFor: warning },
      { duration: critical, keepFiringFor: critical, labels: CRITICAL }
    );

  it.each([
    [300, 300, '5 min', '5 min'],
    [300, 600, '5 min, critical 10 min', '5 min, critical 10 min'],
    [0, 0, 'At once', 'No'],
    [0, 300, 'At once, critical 5 min', 'No, critical 5 min'],
    [300, 0, '5 min, critical at once', '5 min, critical no'],
  ])('warning %i s, critical %i s', (warning, critical, fires, held) => {
    expect(delayText(row(warning, critical), 'forMs')).toBe(fires);
    expect(delayText(row(warning, critical), 'keepFiringMs')).toBe(held);
  });

  it('says a different delay once', () => {
    const slow = { duration: 600, labels: CRITICAL };
    expect(delayText(rowOf({}, slow, slow), 'forMs')).toBe('5 min, critical 10 min');
  });

  it('writes every delay of a severity that has a different one', () => {
    const critical = (duration: number) => ({ duration, labels: CRITICAL });
    const both = '5 min, critical 10 min, critical 5 min';
    expect(delayText(rowOf({}, critical(600), critical(300)), 'forMs')).toBe(both);
    const second = rowOf({}, { duration: 600 }, critical(300));
    expect(delayText(second, 'forMs')).toBe('5 min, warning 10 min');
  });

  it('names the severity of a second rule of the same one', () => {
    expect(delayText(rowOf({}, { duration: 600 }), 'forMs')).toBe('5 min, warning 10 min');
  });
});

describe('the rows of the demo', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it(
    'has 14, and one more that fires after 95 s',
    async () => {
      const source = createSimulatorSource(createWorld(NOW));
      const leave = source.subscribe(() => {});
      const rows = () => {
        const s = source.getSnapshot();
        return ruleRows(source.rules.get().data!, s.ruleAlerts, s.alerts, ruleAlertsKnown(s));
      };
      const first = rows();
      const count = (chip: Parameters<typeof filterRows>[1]) => filterRows(first, chip).length;
      expect((['all', 'critical', 'warning', 'info'] as const).map(count)).toEqual([14, 7, 9, 1]);
      const firing = () => filterRows(rows(), 'firing').map((r) => r.name);
      const opening = [
        'BlueBanquiseHostError',
        'NodeDown',
        'LustreOSTSpaceLow',
        'NodeBMCUnreachable',
        'NodeHighLoad',
        'SlurmNodesDrainedLong',
      ];
      expect(firing()).toEqual(opening);
      const top = (count: number) =>
        rows()
          .slice(0, count)
          .map((r) => r.name);
      expect(top(8)).toEqual([...opening, 'HostOutOfMemory', 'NodeClockSkew']);
      const now = (name: string) => rows().find((r) => r.name === name)!.now;
      expect(now('HostOutOfMemory')).toEqual({ kind: 'pending', count: 1, hosts: ['mg1'] });
      expect(now('NodeClockSkew')).toEqual({ kind: 'silenced', count: 1, hosts: ['svc4'] });
      expect(now('SlurmNodesDrainedLong')).toEqual({ kind: 'firing', count: 1, hosts: [] });
      expect(now('HostSwapUsageHigh')).toEqual({ kind: 'quiet' });

      await vi.advanceTimersByTimeAsync(96_000);
      const later = [...opening.slice(0, 2), 'HostOutOfMemory', ...opening.slice(2)];
      expect(firing()).toEqual(later);
      expect(top(8)).toEqual([...later, 'NodeClockSkew']);
      leave();
    },
    CLUSTER_RUN_TIMEOUT
  );
});
