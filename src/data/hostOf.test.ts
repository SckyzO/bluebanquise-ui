import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ALERT_RULES,
  hostLabelOf,
  hostOf,
  instancePattern,
  type HostRules,
} from './hostOf';

const known = new Set(['c017', 'c1', 'mg1', 'login.a']);
const bmcFirst: HostRules = { labels: ['host'], bmcName: 'bmc-{host}' };
const hostInside: HostRules = { labels: ['host'], bmcName: 'bmc-{host}-ipmi' };

describe('hostOf', () => {
  it.each([
    [{ host: 'c017', instance: 'mg1:9341' }, 'c017'],
    [{ node: 'c017', instance: 'mg1:9341' }, 'c017'],
    [{ host: '', node: 'c017' }, 'c017'], // an empty label is an absent one
    [{ instance: 'c017:9100' }, 'c017'],
    [{ instance: 'c017-bmc' }, 'c017'],
    [{ instance: 'c017-bmc:9290' }, 'c017'],
    [{ instance: 'login.a:9100' }, 'login.a'],
    [{ instance: '[fd00::1]:9100' }, null],
    [{ instance: 'fd00::1' }, null], // an address with no port, not the host fd00:
    [{ instance: ':9100' }, null],
    [{ instance: 'prometheus:9090' }, null],
    [{ host: 'gone', instance: 'c017:9100' }, null], // the first label present decides
    [{}, null],
  ] as [Record<string, string>, string | null][])('%o is about %s', (labels, host) => {
    expect(hostOf(labels, DEFAULT_ALERT_RULES, known)).toBe(host);
  });

  it('trusts the labels while the inventory has not answered', () => {
    expect(hostOf({ instance: 'c017-bmc' }, DEFAULT_ALERT_RULES, null)).toBe('c017');
    expect(hostOf({ instance: 'c017:9100' }, DEFAULT_ALERT_RULES, null)).toBe('c017');
    expect(hostOf({ host: 'gone' }, DEFAULT_ALERT_RULES, null)).toBe('gone');
    expect(hostOf({}, DEFAULT_ALERT_RULES, null)).toBeNull();
  });

  it('takes a port off a name or a bracketed address, and nothing off a bare one', () => {
    expect(hostOf({ instance: 'fd00::1' }, DEFAULT_ALERT_RULES, null)).toBe('fd00::1');
    expect(hostOf({ instance: '[fd00::1]:9100' }, DEFAULT_ALERT_RULES, null)).toBe('[fd00::1]');
    expect(hostOf({ instance: ':9100' }, DEFAULT_ALERT_RULES, null)).toBeNull();
  });

  it('knows no host once the inventory answered with none', () => {
    expect(hostOf({ host: 'c017' }, DEFAULT_ALERT_RULES, new Set())).toBeNull();
  });

  it('takes a host the inventory has for itself, though its name reads as a BMC', () => {
    const both = new Set(['x', 'x-bmc']);
    expect(hostOf({ instance: 'x-bmc:9100' }, DEFAULT_ALERT_RULES, both)).toBe('x-bmc');
  });

  it('reads the BMC name of the site, whichever side the host is on', () => {
    expect(hostOf({ instance: 'bmc-c017:9290' }, bmcFirst, known)).toBe('c017');
    expect(hostOf({ instance: 'c017-bmc' }, bmcFirst, known)).toBeNull();
    expect(hostOf({ instance: 'bmc-c017-ipmi:9290' }, hostInside, known)).toBe('c017');
    expect(hostOf({ instance: 'bmc-c017' }, hostInside, known)).toBeNull();
    expect(hostOf({ instance: '-bmc' }, DEFAULT_ALERT_RULES, null)).toBe('-bmc');
  });

  it('reads the labels of the site, in their order', () => {
    const rules: HostRules = { labels: ['nodename', 'host'], bmcName: '{host}-bmc' };
    expect(hostOf({ host: 'c1', nodename: 'c017' }, rules, known)).toBe('c017');
    expect(hostOf({ node: 'c017' }, rules, known)).toBeNull();
  });
});

describe('hostLabelOf', () => {
  it.each([
    [{ host: 'c017', node: 'c1', instance: 'mg1:9341' }, 'host'],
    [{ node: 'c017', instance: 'mg1:9341' }, 'node'],
    [{ host: '', instance: 'c017:9100' }, 'instance'],
    [{ instance: '' }, null],
    [{ alertname: 'Watchdog' }, null],
  ] as [Record<string, string>, string | null][])('%o names its host in %s', (labels, label) => {
    expect(hostLabelOf(labels, DEFAULT_ALERT_RULES)).toBe(label);
  });

  it('reads a label named like a key of every object only when it is there', () => {
    const rules: HostRules = { labels: ['constructor'], bmcName: '{host}-bmc' };
    expect(hostLabelOf({ instance: 'c017:9100' }, rules)).toBe('instance');
    expect(hostLabelOf({ constructor: 'c017' } as Record<string, string>, rules)).toBe(
      'constructor'
    );
  });
});

describe('instancePattern', () => {
  it.each([
    ['c017', DEFAULT_ALERT_RULES, 'c017(-bmc)?(:[0-9]+)?'],
    ['login.a', DEFAULT_ALERT_RULES, String.raw`login\.a(-bmc)?(:[0-9]+)?`],
    ['g042', bmcFirst, '(g042|bmc-g042)(:[0-9]+)?'],
    ['g042', hostInside, '(g042|bmc-g042-ipmi)(:[0-9]+)?'],
    ['login.a', bmcFirst, String.raw`(login\.a|bmc-login\.a)(:[0-9]+)?`],
    ['c017', { labels: [], bmcName: '{host}.bmc' }, String.raw`c017(\.bmc)?(:[0-9]+)?`],
    ['c017', { labels: [], bmcName: '{host}' }, 'c017(:[0-9]+)?'],
  ] as [string, HostRules, string][])('of %s with %o is %s', (host, rules, pattern) => {
    expect(instancePattern(host, rules)).toBe(pattern);
  });

  it('matches the instances hostOf reads as the host, whole and with its dot as a dot', () => {
    const whole = new RegExp(`^(?:${instancePattern('login.a', DEFAULT_ALERT_RULES)})$`);
    for (const instance of ['login.a', 'login.a:9100', 'login.a-bmc', 'login.a-bmc:9290']) {
      expect(hostOf({ instance }, DEFAULT_ALERT_RULES, known)).toBe('login.a');
      expect(instance).toMatch(whole);
    }
    for (const instance of ['loginxa:9100', 'login.ab', 'xlogin.a']) {
      expect(instance).not.toMatch(whole);
    }
  });
});
