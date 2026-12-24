import { describe, expect, it } from 'vitest';
import { parseMatchers } from '../matchers';
import type { PromAlertingRule, PromRulesResponse } from '../wire';
import { conditionOf, fromRules } from './rules';

describe('conditionOf', () => {
  it.each([
    ['up == 0', { measure: 'up', op: '==', value: 0 }],
    ['a{b="x > 1"} >= 1e2', { measure: 'a{b="x > 1"}', op: '>=', value: 100 }],
    ['a{b="}\\" and"} < 5', { measure: 'a{b="}\\" and"}', op: '<', value: 5 }],
    ['rate(a[1m]) > 0.05', { measure: 'rate(a[1m])', op: '>', value: 0.05 }],
    ['count(time() - a > 86400) > 0', { measure: 'count(time() - a > 86400)', op: '>', value: 0 }],
    ['a > -5', { measure: 'a', op: '>', value: -5 }],
    // As Prometheus writes a large number back.
    ['a <= 1e+06', { measure: 'a', op: '<=', value: 1_000_000 }],
    ["a{b=~'x|y'} != 1", { measure: "a{b=~'x|y'}", op: '!=', value: 1 }],
    ['a{b=`)`} > 1', { measure: 'a{b=`)`}', op: '>', value: 1 }],
    ['sum by (or) (a) > 1', { measure: 'sum by (or) (a)', op: '>', value: 1 }],
    ['android_or_unless > 1', { measure: 'android_or_unless', op: '>', value: 1 }],
    ['a > bool 5', null],
    ['a > 5 and b > 1', null],
    ['a > 5 or b', null],
    ['a unless b > 5', null],
    // Keywords are case-insensitive in PromQL.
    ['a UNLESS b > 5', null],
    ['a > b', null],
    ['5 < a', null],
    ['a > 5 * 2', null],
    ['absent(up)', null],
    [
      'node_edac_uncorrectable_errors_total > 0',
      { measure: 'node_edac_uncorrectable_errors_total', op: '>', value: 0 },
    ],
  ])('%s', (query, condition) => expect(conditionOf(query)).toEqual(condition));
});

const rule: PromAlertingRule = {
  type: 'alerting',
  name: 'HostOutOfMemory',
  query: 'instance:node_memory_available:percent < 10',
  duration: 300,
  keepFiringFor: 600,
  labels: { severity: 'critical' },
  annotations: {},
  health: 'ok',
};

const answer = (...rules: PromAlertingRule[]): PromRulesResponse => ({
  status: 'success',
  data: { groups: [{ name: 'node', file: '/etc/prometheus/rules/node.yml', rules }] },
});
const one = (over: Partial<PromAlertingRule>) => fromRules(answer({ ...rule, ...over }))[0]!;

describe('fromRules', () => {
  it('gives each rule with its delays in milliseconds and its condition', () => {
    expect(fromRules(answer(rule))).toEqual([
      {
        name: 'HostOutOfMemory',
        severity: 'critical',
        query: 'instance:node_memory_available:percent < 10',
        forMs: 300_000,
        keepFiringMs: 600_000,
        evaluated: true,
        error: null,
        condition: { measure: 'instance:node_memory_available:percent', op: '<', value: 10 },
        ignored: false,
      },
    ]);
  });

  it('reads the rules of every group', () => {
    const two = answer(rule);
    two.data.groups.push({ name: 'other', file: 'o.yml', rules: [{ ...rule, name: 'Other' }] });
    expect(fromRules(two).map((r) => r.name)).toEqual(['HostOutOfMemory', 'Other']);
  });

  it('a rule with no keep_firing_for is held for no time', () => {
    expect(one({ keepFiringFor: undefined }).keepFiringMs).toBe(0);
  });

  it('reads a missing or unknown severity as warning', () => {
    expect(one({ labels: {} }).severity).toBe('warning');
    expect(one({ labels: { severity: 'page' } }).severity).toBe('warning');
    expect(one({ labels: { severity: 'info' } }).severity).toBe('info');
  });

  it('keeps the error of a rule Prometheus cannot evaluate', () => {
    expect(one({ health: 'err', lastError: 'many-to-many' }).error).toBe('many-to-many');
    expect(one({ health: 'unknown' }).error).toBeNull();
  });

  it('says of a rule whether Prometheus has evaluated it', () => {
    const health = ['ok', 'err', 'unknown'] as const;
    expect(health.map((h) => one({ health: h }).evaluated)).toEqual([true, true, false]);
  });

  it.each([undefined, ''])('gives a text to an error with the reason %j', (lastError) => {
    expect(one({ health: 'err', lastError }).error).toBe('Prometheus gave no reason');
  });

  it('leaves out a rule that does not alert', () => {
    const recording = { ...rule, type: 'recording' } as unknown as PromAlertingRule;
    expect(fromRules(answer(recording))).toEqual([]);
  });

  describe('flags a rule whose every alert the site ignores', () => {
    const ignored = (matchers: string, labels: Record<string, string> = {}) =>
      fromRules(answer({ ...rule, labels }), parseMatchers(matchers))[0]!.ignored;

    it('by its name', () => {
      expect(ignored('alertname="HostOutOfMemory"')).toBe(true);
      expect(ignored('alertname=~"Host.+"')).toBe(true);
      expect(ignored('alertname="NodeDown"')).toBe(false);
      // The name of the rule wins over a label of that name.
      expect(ignored('alertname="Other"', { alertname: 'Other' })).toBe(false);
    });

    it('by a label it sets, with every matcher', () => {
      expect(ignored('team="storage"', { team: 'storage' })).toBe(true);
      expect(ignored('team!="storage"', { team: 'network' })).toBe(true);
      expect(ignored('team="storage"', { team: 'network' })).toBe(false);
      const both = 'alertname="HostOutOfMemory", team="storage"';
      expect(ignored(both, { team: 'storage' })).toBe(true);
      expect(ignored(both, { team: 'network' })).toBe(false);
    });

    it('not by a label the series can add to the alert', () => {
      expect(ignored('env!="prod"')).toBe(false);
      expect(ignored('alertname="HostOutOfMemory", env!="prod"')).toBe(false);
      // Nor by one whose value Prometheus writes for each alert.
      expect(ignored('team!="storage"', { team: '{{ $labels.team }}' })).toBe(false);
    });
  });
});
