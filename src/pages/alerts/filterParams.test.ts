import { describe, expect, it } from 'vitest';
import type { Alert } from '../../data/model';
import { alertFilterFromParams, alertFilterToParams, alertsFilteredOn } from './filterParams';
import { SEVERITIES, type AlertFilter } from './groups';

const DEFAULT: AlertFilter = { severities: new Set(SEVERITIES), state: 'all', query: '' };

describe('the alert filter in the URL', () => {
  it('round-trips every filter', () => {
    const filter: AlertFilter = {
      severities: new Set(['critical', 'info']),
      state: 'firing',
      query: 'disk full',
      rack: 'r05',
      group: 'fn_compute',
      hw: 'hw_dell',
      partition: 'gpu',
    };
    const params = alertFilterToParams(filter);
    expect(alertFilterFromParams(new URLSearchParams(params.toString()))).toEqual(filter);
    expect(params.get('severity')).toBe('critical,info');
  });

  it('round-trips no severity at all', () => {
    const filter = { ...DEFAULT, severities: new Set<Alert['severity']>() };
    const back = alertFilterFromParams(new URLSearchParams(alertFilterToParams(filter).toString()));
    expect(back.severities.size).toBe(0);
  });

  it('leaves defaults out of the URL', () => {
    expect(alertFilterToParams(DEFAULT).toString()).toBe('');
    expect(alertFilterFromParams(new URLSearchParams())).toEqual(DEFAULT);
    expect(alertFilterToParams({ ...DEFAULT, rack: '' }).toString()).toBe('');
  });

  it('an unknown severity, state or empty label falls back to the default', () => {
    const p = new URLSearchParams('severity=bogus&state=nope&rack=&group=');
    expect(alertFilterFromParams(p)).toEqual(DEFAULT);
    expect(alertFilterFromParams(new URLSearchParams('severity=bogus,warning')).severities).toEqual(
      new Set(['warning'])
    );
  });
});

describe('alertsFilteredOn', () => {
  it('uses the label filter for a host label, and the search for a name', () => {
    expect(alertsFilteredOn('rack', 'r01')).toBe('/alerts?rack=r01');
    expect(alertsFilteredOn('hw', 'dell r640')).toBe('/alerts?hw=dell+r640');
    expect(alertsFilteredOn('name', 'NodeDown')).toBe('/alerts?q=NodeDown');
    expect(alertFilterFromParams(new URLSearchParams('rack=r01&q=x')).rack).toBe('r01');
  });
});
