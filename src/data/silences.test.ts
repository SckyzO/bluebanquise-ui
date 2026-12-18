import { describe, expect, it } from 'vitest';
import { silence } from '../sim/alerts';
import { INVENTORY } from '../sim/inventory';
import { serialize } from '../sim/serialize';
import { createWorld, type World } from '../sim/world';
import type { Silence } from './model';
import { fromWire } from './normalize';
import { hostMatcher, hostsOf, silencesOn } from './silences';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const HOUR = 3600e3;

const silencesOf = (w: World) => fromWire(serialize(w, w.now), INVENTORY, w.now, 1).silences;

const made = (matchers: Silence['matchers'], state: Silence['state'] = 'active'): Silence => ({
  id: 's-1',
  matchers,
  createdBy: 'jdoe',
  comment: 'c',
  startsAt: NOW,
  endsAt: NOW + HOUR,
  state,
});
const host = (value: string, isRegex = false, isEqual = true) => ({
  name: 'host',
  value,
  isRegex,
  isEqual,
});

describe('hostMatcher', () => {
  it('one host is an equal matcher, several a regex of their names', () => {
    expect(hostMatcher(['c301'])).toEqual(host('c301'));
    expect(hostMatcher(['c301', 'c302'])).toEqual(host('c301|c302', true));
  });

  it('escapes the names, so a dotted one matches itself only', () => {
    const m = hostMatcher(['login.a', 'c301']);
    expect(m.value).toBe('login\\.a|c301');
    expect(hostsOf(made([m]), ['login.a', 'loginxa', 'c301'])).toEqual(['login.a', 'c301']);
  });

  it('has no matcher for no host', () => {
    expect(() => hostMatcher([])).toThrow(/host/);
  });
});

describe('silencesOn', () => {
  it('c301|c302 is on c301 and c302, never on c3011 or c30, from the wire and back', () => {
    const w = createWorld(NOW);
    const id = silence(
      w,
      { alertname: 'NodeDown', hosts: ['c301', 'c302'], endsAt: NOW + HOUR, comment: 'rack r10' },
      'jdoe'
    );
    const silences = silencesOf(w);
    const on = (name: string) => silencesOn(silences, [name]).map((s) => s.id);
    expect(on('c301')).toEqual([id]);
    expect(on('c302')).toEqual([id]);
    expect(on('c3011')).toEqual([]);
    expect(on('c30')).toEqual([]);
    expect(on('c303')).toEqual([]);
    const ours = silences.find((s) => s.id === id)!;
    expect(
      hostsOf(
        ours,
        INVENTORY.map((h) => h.name)
      )
    ).toEqual(['c301', 'c302']);
  });

  it("svc4's seeded silence is on svc4, through the wire", () => {
    const silences = silencesOf(createWorld(NOW));
    expect(silencesOn(silences, ['svc4']).map((s) => s.comment)).toEqual(['chrony rework on svc4']);
    expect(silencesOn(silences, ['svc40', 'c001'])).toEqual([]);
  });

  it('reads a host regex as a list of names, whole, as Alertmanager anchors it', () => {
    expect(silencesOn([made([host('c30', true)])], ['c301'])).toEqual([]);
    expect(hostsOf(made([host('c301|c302', true)]), ['c301', 'c302', 'c3011'])).toEqual([
      'c301',
      'c302',
    ]);
  });

  it('reads a host regex as a prefix followed by .*', () => {
    expect(hostsOf(made([host('c0.*', true)]), ['c001', 'c099', 'c101', 'c0'])).toEqual([
      'c001',
      'c099',
      'c0',
    ]);
  });

  it('any other host regex puts the silence on no node', () => {
    const other = ['c30.', 'c30[12]', '(?i)C301', 'c3.*1', 'c30\\d', 'c301|c30.*', '\\'];
    for (const value of other) {
      expect(silencesOn([made([host(value, true)])], ['c301', 'C301']), value).toEqual([]);
    }
    // Negated, it is read the same way: unread, the silence is on no node.
    expect(hostsOf(made([host('c0.*', true), host('c00[2]', true, false)]), ['c001'])).toEqual([]);
  });

  it('a host regex built to hang a regex engine returns at once and matches nothing', () => {
    const host60 = `${'a'.repeat(59)}b`;
    const started = performance.now();
    expect(silencesOn([made([host('(a+)+$', true)])], [host60])).toEqual([]);
    expect(performance.now() - started).toBeLessThan(100);
  });

  it('a silence with no host matcher, or only a negative one, is on no node', () => {
    const byName = made([{ name: 'alertname', value: 'NodeDown', isRegex: false, isEqual: true }]);
    expect(silencesOn([byName], ['c001'])).toEqual([]);
    expect(silencesOn([made([host('c001', false, false)])], ['c002'])).toEqual([]);
    expect(silencesOn([made([host('c00.*', true, false)])], ['c101'])).toEqual([]);
  });

  it('every host matcher holds: a negative one takes its hosts out', () => {
    const s = made([host('c00.*', true), host('c002', false, false)]);
    expect(hostsOf(s, ['c001', 'c002', 'c003'])).toEqual(['c001', 'c003']);
    const list = made([host('c00.*', true), host('c001|c003', true, false)]);
    expect(hostsOf(list, ['c001', 'c002', 'c003'])).toEqual(['c002']);
  });

  it('only an active silence is on a node, whatever its matchers', () => {
    expect(silencesOn([made([host('c001')], 'expired')], ['c001'])).toEqual([]);
    expect(silencesOn([made([host('c001')], 'pending')], ['c001'])).toEqual([]);
    expect(hostsOf(made([host('c001')], 'expired'), ['c001'])).toEqual(['c001']);
  });
});
