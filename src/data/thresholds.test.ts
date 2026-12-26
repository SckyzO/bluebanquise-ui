import { describe, expect, it } from 'vitest';
import type { Alert, RuleAlert, SourceTile } from './model';
import { fromRules } from './normalize/rules';
import {
  levelOf,
  lineOf,
  ruleAlertsKnown,
  ruleNote,
  settingText,
  thresholdsOf,
  type RuleLine,
} from './thresholds';
import type { PromAlertingRule } from './wire';

const NOW = Date.UTC(2026, 11, 23, 12);
const SECOND = 1000;
const MINUTE = 60 * SECOND;

const AVAILABLE = 'instance:node_memory_available:percent';
const USED = 'instance:node_memory_used:percent';
const TEMPERATURE = 'node_hwmon_temp_celsius';

/** The rule as Prometheus gives it, `for` 5 min and held for 10. */
const ruleOf = (query: string, over: Partial<PromAlertingRule> = {}) =>
  fromRules({
    status: 'success',
    data: {
      groups: [
        {
          name: 'node',
          file: 'node.yml',
          rules: [
            {
              type: 'alerting',
              name: 'HostOutOfMemory',
              query,
              duration: 300,
              keepFiringFor: 600,
              labels: { severity: 'warning' },
              annotations: {},
              health: 'ok',
              ...over,
            },
          ],
        },
      ],
    },
  })[0]!;

const line = (query: string, over: Partial<PromAlertingRule> = {}): RuleLine => {
  const found = lineOf(ruleOf(query, over));
  if (found === null) throw new Error(`no line for ${query}`);
  return found;
};
const CRITICAL = { labels: { severity: 'critical' } };

describe('lineOf', () => {
  it('reads the memory available as the memory used', () => {
    const rule = ruleOf(`${AVAILABLE}{job!~"a|b", rack="r1"} < 10`);
    expect(lineOf(rule)).toEqual({
      metric: 'memory',
      severity: 'warning',
      at: 90,
      inclusive: false,
      series: AVAILABLE,
      matchers: [
        { name: 'job', op: '!~', value: 'a|b' },
        { name: 'rack', op: '=', value: 'r1' },
      ],
      selector: `${AVAILABLE}{job!~"a|b", rack="r1"}`,
      rule,
    });
  });

  it.each([
    [`${AVAILABLE} < 7.5`, 'memory', 92.5, false],
    [`${AVAILABLE} <= 10`, 'memory', 90, true],
    // 100 - 92.3 is 7.700000000000003.
    [`${AVAILABLE} < 92.3`, 'memory', 7.7, false],
    [`${USED} > 85`, 'memory', 85, false],
    [`${USED} >= 85.5`, 'memory', 85.5, true],
    [`${TEMPERATURE} > 75`, 'temperature', 75, false],
    [`${TEMPERATURE} >= 75`, 'temperature', 75, true],
  ])('%s', (query, metric, at, inclusive) => {
    expect(lineOf(ruleOf(query))).toMatchObject({ metric, at, inclusive });
  });

  it.each([`${TEMPERATURE} > 75`, `${TEMPERATURE}{} > 75`, `${TEMPERATURE}{ } > 75`])(
    '%s has no matcher',
    (query) => expect(line(query).matchers).toEqual([])
  );

  it('keeps the severity of the rule', () => {
    expect(line(`${TEMPERATURE} > 85`, CRITICAL).severity).toBe('critical');
  });

  it.each([
    ['the other way round, available', `${AVAILABLE} > 10`],
    ['the other way round, used', `${USED} < 10`],
    ['the other way round, temperature', `${TEMPERATURE} < 5`],
    ['an equality', `${TEMPERATURE} == 75`],
    ['a difference', `${TEMPERATURE} != 75`],
    ['a function around the series', `max(${TEMPERATURE}) > 75`],
    ['something after the series', `${TEMPERATURE} offset 5m > 75`],
    ['two series', `${TEMPERATURE}{chip="a"} - ${TEMPERATURE}{chip="b"} > 75`],
    ['another series', 'instance:node_load15_per_core:ratio >= 2'],
    ['a name every object has', 'constructor > 2'],
    ['a selector that cannot be read', `${TEMPERATURE}{chip=~"[[:alpha:]]+"} > 75`],
    ['no simple form', `${TEMPERATURE} > 75 and up == 1`],
  ])('draws nothing for %s', (_, query) => expect(lineOf(ruleOf(query))).toBeNull());

  it('draws nothing for an info rule', () => {
    expect(lineOf(ruleOf(`${TEMPERATURE} > 75`, { labels: { severity: 'info' } }))).toBeNull();
  });
});

describe('thresholdsOf', () => {
  const low = line(`${USED}{rack="r1"} > 85`);
  const high = line(`${USED}{rack="r2"} > 90`);
  const critical = line(`${USED} > 95`, CRITICAL);
  const hot = line(`${TEMPERATURE} > 75`);
  const lines = [high, low, critical, hot];
  const of = (...covered: RuleLine[]) =>
    thresholdsOf(lines, 'memory', new Set(covered.map((l) => l.selector)));

  it('has no line when no selector covers the host', () => {
    expect(of()).toEqual({ warning: null, critical: null, covering: [] });
  });

  it('takes the lowest line of a severity, and keeps every one that covers', () => {
    expect(of(low, high, critical)).toEqual({
      warning: low,
      critical,
      covering: [high, low, critical],
    });
  });

  it('leaves out a line that does not cover the host', () => {
    expect(of(high)).toEqual({ warning: high, critical: null, covering: [high] });
  });

  it('leaves out the lines of the other chart', () => {
    expect(of(hot).covering).toEqual([]);
    expect(thresholdsOf(lines, 'temperature', new Set([hot.selector])).warning).toBe(hot);
  });

  it('at one number, takes the line that counts it as over', () => {
    const over = line(`${USED} > 90`);
    const from = line(`${USED} >= 90`);
    const covered = new Set([USED]);
    expect(thresholdsOf([over, from], 'memory', covered).warning).toBe(from);
    expect(thresholdsOf([from, over], 'memory', covered).warning).toBe(from);
  });
});

describe('levelOf', () => {
  const both = thresholdsOf(
    [line(`${AVAILABLE} < 10`), line(`${AVAILABLE} < 5`, CRITICAL)],
    'memory',
    new Set([AVAILABLE])
  );

  it.each([
    [90.4, null],
    [90.6, 'warning'],
    [95.4, 'warning'],
    [95.6, 'critical'],
    [undefined, null],
  ])('%s is %s with 90 and 95', (value, level) => expect(levelOf(both, value)).toBe(level));

  it('counts the threshold itself when the rule does', () => {
    const hot = [line(`${TEMPERATURE} >= 75`)];
    const inclusive = thresholdsOf(hot, 'temperature', new Set([TEMPERATURE]));
    expect(levelOf(inclusive, 75.2)).toBe('warning');
    expect(levelOf(inclusive, 74.4)).toBeNull();
  });

  it('has none without a line', () => {
    expect(levelOf({ warning: null, critical: null, covering: [] }, 99)).toBeNull();
  });
});

describe('ruleNote', () => {
  const warning = line(`${AVAILABLE} < 10`);
  const critical = line(`${AVAILABLE} < 5`, CRITICAL);
  const covered = (...lines: RuleLine[]) =>
    thresholdsOf(lines, 'memory', new Set(lines.map((l) => l.selector)));

  /** An alert of Prometheus on mg1, active for `activeMs`. */
  const active = (activeMs: number, over: Partial<RuleAlert> = {}): RuleAlert => ({
    name: 'HostOutOfMemory',
    severity: 'warning',
    host: 'mg1',
    state: 'firing',
    activeAt: NOW - activeMs,
    keepFiringSince: null,
    ignored: false,
    labels: {},
    ...over,
  });
  const pending = (activeMs: number, over: Partial<RuleAlert> = {}) =>
    active(activeMs, { state: 'pending', ...over });
  /** The same alert, as Alertmanager has it. */
  const am = (state: Alert['state'], over: Partial<Alert> = {}): Alert => ({
    fp: `${state}-1`,
    name: 'HostOutOfMemory',
    severity: 'warning',
    host: 'mg1',
    summary: '',
    since: NOW,
    state,
    labels: {},
    ...over,
  });

  const note = (over: Partial<Parameters<typeof ruleNote>[0]> = {}) =>
    ruleNote({
      thresholds: covered(warning, critical),
      ruleAlerts: [],
      alerts: [],
      alertsKnown: true,
      now: NOW,
      ...over,
    });

  describe('with no alert', () => {
    it('says after how long the rule fires', () => {
      expect(note()).toEqual({
        badge: null,
        rule: 'HostOutOfMemory',
        text: ' fires after 5 min above',
      });
    });

    it('says at once for a rule with no `for`', () => {
      const now = covered(line(`${AVAILABLE} < 10`, { duration: 0 }));
      expect(note({ thresholds: now }).text).toBe(' fires at once above');
    });

    it('does not say that all is well when the alerts are not known', () => {
      expect(note({ alertsKnown: false })).toEqual({
        badge: null,
        rule: 'HostOutOfMemory',
        text: ' fires after 5 min above, alert state unknown',
      });
    });

    it('does not say that all is well for a rule Prometheus cannot evaluate', () => {
      const broken = covered(line(`${AVAILABLE} < 10`, { health: 'err', lastError: '' }));
      expect(note({ thresholds: broken }).text).toBe(
        ' fires after 5 min above, alert state unknown'
      );
      expect(note({ thresholds: broken, alertsKnown: false }).text).toBe(
        ' fires after 5 min above, alert state unknown'
      );
      const ruleAlerts = [active(8 * MINUTE)];
      expect(note({ thresholds: broken, ruleAlerts }).text).toBe(', warning, for 3 min');
    });

    it('nor for a rule in error beside the one the text is about', () => {
      const broken = line(`${AVAILABLE} < 5`, { ...CRITICAL, health: 'err' });
      expect(note({ thresholds: covered(warning, broken) }).text).toBe(
        ' fires after 5 min above, alert state unknown'
      );
    });

    it('nor for one it has not evaluated yet, as after a restart', () => {
      const unread = line(`${AVAILABLE} < 5`, { ...CRITICAL, health: 'unknown' });
      expect(note({ thresholds: covered(warning, unread) }).text).toBe(
        ' fires after 5 min above, alert state unknown'
      );
      const ruleAlerts = [active(8 * MINUTE)];
      expect(note({ thresholds: covered(warning, unread), ruleAlerts }).badge).toBe('Firing');
    });

    it('uses the `for` of the rule that covers the host, among two of one name', () => {
      const storage = line(`${AVAILABLE}{job="storage"} < 10`, { duration: 600 });
      const login = line(`${AVAILABLE}{job="login"} < 10`, { duration: 60 });
      const on = (selector: string) =>
        thresholdsOf([storage, login], 'memory', new Set([selector]));
      expect(note({ thresholds: on(storage.selector) }).text).toBe(' fires after 10 min above');
      expect(note({ thresholds: on(login.selector) }).text).toBe(' fires after 1 min above');
      const ruleAlerts = [active(8 * MINUTE)];
      expect(note({ thresholds: on(login.selector), ruleAlerts }).text).toBe(
        ', warning, for 7 min'
      );
    });

    it('is about the warning line, or the critical one alone', () => {
      const other = line(`${AVAILABLE} < 5`, { ...CRITICAL, name: 'Other', duration: 60 });
      expect(note({ thresholds: covered(other, warning) }).rule).toBe('HostOutOfMemory');
      expect(note({ thresholds: covered(other) })).toEqual({
        badge: null,
        rule: 'Other',
        text: ' fires after 1 min above',
      });
    });

    it('leaves out an alert of no line of the chart', () => {
      const ruleAlerts = [
        active(8 * MINUTE, { name: 'NodeDown' }),
        active(8 * MINUTE, { severity: 'critical' }),
      ];
      expect(note({ thresholds: covered(warning), ruleAlerts }).badge).toBeNull();
    });

    it('names no rule when no line covers the host', () => {
      const none = { badge: null, rule: null, text: 'No alert threshold to draw for this host' };
      expect(note({ thresholds: covered() })).toEqual(none);
      expect(note({ thresholds: covered(), alertsKnown: false })).toEqual(none);
    });
  });

  describe('pending', () => {
    it.each([
      [205 * SECOND, ', warning, fires in 2 min'],
      [4 * MINUTE, ', warning, fires in 1 min'],
      [5 * MINUTE, ', warning, fires at the next evaluation'],
      [6 * MINUTE, ', warning, fires at the next evaluation'],
    ])('for %i ms', (activeMs, text) => {
      expect(note({ ruleAlerts: [pending(activeMs)] })).toEqual({
        badge: 'Pending',
        rule: 'HostOutOfMemory',
        text,
      });
    });

    it('has no more time left than the `for`, when the clock of the browser is behind', () => {
      expect(note({ ruleAlerts: [pending(-2 * SECOND)] }).text).toBe(', warning, fires in 5 min');
    });

    it.each([
      [30, 0, 'in 30 s'],
      [90, 0, 'in 1 min 30 s'],
      [90, 45, 'in 1 min'],
    ])('never says more than a `for` of %i s, after %i s', (duration, active, due) => {
      const short = covered(line(`${AVAILABLE} < 10`, { duration }));
      const { text } = note({ thresholds: short, ruleAlerts: [pending(active * SECOND)] });
      expect(text).toBe(`, warning, fires ${due}`);
    });

    it('writes the hours of a long time left', () => {
      const long = covered(line(`${AVAILABLE} < 10`, { duration: 7200 }));
      const { text } = note({ thresholds: long, ruleAlerts: [pending(1790 * SECOND)] });
      expect(text).toBe(', warning, fires in 1 h 31 min');
    });
  });

  describe('firing', () => {
    const three = { badge: 'Firing', rule: 'HostOutOfMemory', text: ', warning, for 3 min' };

    it('counts from the end of the `for`', () => {
      const ruleAlerts = [active(8 * MINUTE)];
      expect(note({ ruleAlerts, alerts: [am('firing')] })).toEqual(three);
    });

    it('does not wait for Alertmanager', () => {
      expect(note({ ruleAlerts: [active(5 * MINUTE + 10 * SECOND)] })).toEqual({
        badge: 'Firing',
        rule: 'HostOutOfMemory',
        text: ', warning, for 0 min',
      });
    });

    it('keeps its text when the alerts are no longer known', () => {
      expect(note({ ruleAlerts: [active(8 * MINUTE)], alertsKnown: false })).toEqual(three);
    });

    it.each([
      [2, ', warning: back under the threshold, ends in 8 min'],
      [10, ', warning: back under the threshold, ends at the next evaluation'],
      [11, ', warning: back under the threshold, ends at the next evaluation'],
    ])('held, back under the threshold for %i min', (minutes, text) => {
      const ruleAlerts = [active(30 * MINUTE, { keepFiringSince: NOW - minutes * MINUTE })];
      expect(note({ ruleAlerts })).toEqual({ badge: 'Firing', rule: 'HostOutOfMemory', text });
    });

    it('is held no longer than the setting, when the clock of the browser is behind', () => {
      const ruleAlerts = [active(30 * MINUTE, { keepFiringSince: NOW + 2 * SECOND })];
      expect(note({ ruleAlerts }).text).toBe(', warning: back under the threshold, ends in 10 min');
    });

    it('speaks of a rule whose line is not the one drawn', () => {
      const second = line(`${AVAILABLE} < 8`, { name: 'HostMemoryLow' });
      const ruleAlerts = [active(8 * MINUTE, { name: 'HostMemoryLow' })];
      expect(note({ thresholds: covered(warning, second), ruleAlerts })).toEqual({
        ...three,
        rule: 'HostMemoryLow',
      });
    });

    it('counts the oldest of several alerts of one rule', () => {
      const ruleAlerts = [active(6 * MINUTE), active(8 * MINUTE), active(7 * MINUTE)];
      expect(note({ ruleAlerts })).toEqual(three);
    });
  });

  describe('with one alert per sensor', () => {
    const held = (activeMin: number, sinceMin: number) =>
      active(activeMin * MINUTE, { keepFiringSince: NOW - sinceMin * MINUTE });

    it('is not back under the threshold while a sensor is still over', () => {
      const ruleAlerts = [held(30, 2), active(8 * MINUTE), active(7 * MINUTE)];
      const text = ', warning, for 3 min';
      expect(note({ ruleAlerts }).text).toBe(text);
      expect(note({ ruleAlerts: [...ruleAlerts].reverse() }).text).toBe(text);
    });

    it('ends with the last one held', () => {
      const ruleAlerts = [held(30, 6), held(20, 2), held(25, 4)];
      const text = ', warning: back under the threshold, ends in 8 min';
      expect(note({ ruleAlerts }).text).toBe(text);
      expect(note({ ruleAlerts: [...ruleAlerts].reverse() }).text).toBe(text);
    });
  });

  describe('silenced or inhibited', () => {
    const ruleAlerts = [active(8 * MINUTE)];

    it.each([
      ['silenced', 'Silenced'],
      ['inhibited', 'Inhibited'],
    ] as const)('%s', (state, badge) => {
      expect(note({ ruleAlerts, alerts: [am(state)] })).toEqual({
        badge,
        rule: 'HostOutOfMemory',
        text: ', warning, for 3 min',
      });
    });

    it.each([
      ['host', { host: 'mg2' }],
      ['name', { name: 'NodeDown' }],
      ['severity', { severity: 'critical' }],
    ] as const)('not by an alert of another %s', (_, over) => {
      expect(note({ ruleAlerts, alerts: [am('silenced', over)] }).badge).toBe('Firing');
    });

    it('not while another alert of the rule, on another sensor, still fires', () => {
      expect(note({ ruleAlerts, alerts: [am('silenced'), am('firing')] }).badge).toBe('Firing');
      // The snapshot's alerts hold the pending ones too, which Alertmanager does not know.
      expect(note({ ruleAlerts, alerts: [am('pending'), am('silenced')] }).badge).toBe('Silenced');
    });

    it('does not make a pending alert silenced', () => {
      expect(note({ ruleAlerts: [pending(0)], alerts: [am('silenced')] }).badge).toBe('Pending');
    });
  });

  describe('ignored by the site', () => {
    const ignored = { ignored: true } as const;

    it('has its own badge, and the text of its state', () => {
      const badge = 'Ignored by BBUI';
      const rule = 'HostOutOfMemory';
      expect(note({ ruleAlerts: [active(8 * MINUTE, ignored)] })).toEqual({
        badge,
        rule,
        text: ', warning, for 3 min',
      });
      expect(note({ ruleAlerts: [pending(4 * MINUTE, ignored)] })).toEqual({
        badge,
        rule,
        text: ', warning, fires in 1 min',
      });
    });

    it('comes after an alert that is not, even a pending one of a lower severity', () => {
      const worse = active(8 * MINUTE, { ...ignored, severity: 'critical' });
      expect(note({ ruleAlerts: [worse, active(8 * MINUTE)] })).toMatchObject({
        badge: 'Firing',
        text: ', warning, for 3 min',
      });
      expect(note({ ruleAlerts: [worse, pending(4 * MINUTE)] }).badge).toBe('Pending');
    });
  });

  describe('with several severities', () => {
    const criticalAlert = { severity: 'critical' } as const;

    it('takes the worst that fires', () => {
      const ruleAlerts = [active(20 * MINUTE), active(8 * MINUTE, criticalAlert)];
      const critical3 = { badge: 'Firing', rule: 'HostOutOfMemory', text: ', critical, for 3 min' };
      expect(note({ ruleAlerts })).toEqual(critical3);
      const alerts = [am('inhibited'), am('firing', criticalAlert)];
      expect(note({ ruleAlerts, alerts })).toEqual(critical3);
    });

    it('takes one that fires before a worse one that is silenced', () => {
      const ruleAlerts = [active(8 * MINUTE), active(8 * MINUTE, criticalAlert)];
      const alerts = [am('firing'), am('silenced', criticalAlert)];
      expect(note({ ruleAlerts, alerts })).toMatchObject({
        badge: 'Firing',
        text: ', warning, for 3 min',
      });
    });

    it('takes a silenced one before a worse one that is pending', () => {
      const ruleAlerts = [active(8 * MINUTE), pending(MINUTE, criticalAlert)];
      expect(note({ ruleAlerts, alerts: [am('silenced')] }).badge).toBe('Silenced');
    });

    it('takes the worst pending', () => {
      const ruleAlerts = [pending(2 * MINUTE), pending(MINUTE, criticalAlert)];
      expect(note({ ruleAlerts })).toMatchObject({
        badge: 'Pending',
        text: ', critical, fires in 4 min',
      });
    });
  });
});

describe('ruleAlertsKnown', () => {
  const tile = (over: Partial<SourceTile>): SourceTile => ({
    state: 'ok',
    text: '',
    version: null,
    asOf: NOW,
    refresh: 10,
    failure: null,
    ...over,
  });
  const known = (prometheus: Partial<SourceTile>, others: Partial<SourceTile> = {}) =>
    ruleAlertsKnown({
      now: NOW,
      sources: {
        supervision: tile(others),
        operation: tile(others),
        slurm: tile(others),
        alertmanager: tile(others),
        prometheus: tile(prometheus),
        loki: tile(others),
      },
    });

  it('is false before the first answer', () => expect(known({ asOf: 0 })).toBe(false));

  it('is false after three periods', () => {
    expect(known({ asOf: NOW - 30 * SECOND })).toBe(true);
    expect(known({ asOf: NOW - 31 * SECOND })).toBe(false);
  });

  it('is true after one failed read, whatever the tile says', () => {
    const failure = {
      kind: 'down',
      message: '502',
      since: NOW - 10 * SECOND,
      count: 1,
      refusedLogin: false,
    } as const;
    expect(known({ asOf: NOW - 10 * SECOND, state: 'unknown', failure })).toBe(true);
  });

  it('does not depend on Alertmanager', () => {
    expect(known({}, { asOf: 0, state: 'unknown' })).toBe(true);
  });
});

describe('settingText', () => {
  it.each([
    [15_000, '15 s'],
    [90_000, '1 min 30 s'],
    [300_000, '5 min'],
    [3_600_000, '1 h'],
    [5_400_000, '1 h 30 min'],
  ])('%i ms is %s', (ms, text) => expect(settingText(ms)).toBe(text));
});
