import { Gpu } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import {
  HOST_SECTIONS,
  SECTION_ICONS,
  redirectOf,
  sectionHref,
  sectionLabel,
  sectionOf,
  sectionOfTab,
  sectionTitle,
} from './sections';

const P = (search: string) => new URLSearchParams(search);

describe('the host sections', () => {
  it('come in order, with their labels', () => {
    expect([...HOST_SECTIONS]).toEqual([
      'overview',
      'probes',
      'metrics',
      'gpus',
      'jobs',
      'journal',
      'logs',
      'console',
      'inventory',
    ]);
    expect(HOST_SECTIONS.map((s) => sectionLabel(s, true))).toEqual([
      'Overview',
      'Probes',
      'Metrics',
      'GPUs',
      'Jobs',
      'Journal',
      'Logs',
      'Console',
      'Inventory',
    ]);
    expect(SECTION_ICONS.gpus).toBe(Gpu);
  });

  it('name the Journal Events where no store keeps notes and a logbook', () => {
    const changed = HOST_SECTIONS.filter((s) => sectionLabel(s, false) !== sectionLabel(s, true));
    expect(changed).toEqual(['journal']);
    expect(sectionLabel('journal', false)).toBe('Events');
  });

  it('sectionOf reads the rest of the URL: none is the Overview, a sub-page is itself, else null', () => {
    expect(sectionOf(undefined)).toBe('overview');
    expect(sectionOf('')).toBe('overview');
    expect(sectionOf('logs')).toBe('logs');
    expect(sectionOf('gpus')).toBe('gpus');
    for (const rest of ['overview', 'events', 'nope', 'logs/x']) {
      expect(sectionOf(rest), rest).toBeNull();
    }
  });

  it('sectionOfTab reads an old tab: events is the Journal, an unknown one the Overview', () => {
    expect(sectionOfTab('events')).toBe('journal');
    expect(sectionOfTab('nope')).toBe('overview');
    expect(sectionOfTab('overview')).toBe('overview');
    for (const s of HOST_SECTIONS.slice(1)) expect(sectionOfTab(s)).toBe(s);
  });

  it('redirectOf sends an old ?tab= link to its section, keeping the other parameters', () => {
    expect(redirectOf('c017', undefined, P('tab=events&range=6h&director=1'))).toEqual({
      pathname: '/hosts/c017/journal',
      search: '?range=6h&director=1',
    });
    expect(redirectOf('c017', undefined, P('tab=overview&range=6h'))).toEqual({
      pathname: '/hosts/c017',
      search: '?range=6h',
    });
    expect(redirectOf('c017', undefined, P('tab=nope'))).toEqual({
      pathname: '/hosts/c017',
      search: '',
    });
    expect(redirectOf('g042', undefined, P('tab=inventory&director=1'))).toEqual({
      pathname: '/hosts/g042/inventory',
      search: '?director=1',
    });
  });

  it('redirectOf sends an unknown segment to the Overview, keeping the search', () => {
    for (const rest of ['nope', 'overview', 'logs/x']) {
      expect(redirectOf('c017', rest, P('range=6h')), rest).toEqual({
        pathname: '/hosts/c017',
        search: '?range=6h',
      });
    }
  });

  it('redirectOf leaves a canonical address alone', () => {
    expect(redirectOf('c017', 'logs', P('tab=probes'))).toBeNull();
    expect(redirectOf('c017', undefined, P('range=6h'))).toBeNull();
  });

  it('redirectOf drops a trailing slash, keeping the section and the search', () => {
    expect(redirectOf('c017', 'logs/', P('range=6h'))).toEqual({
      pathname: '/hosts/c017/logs',
      search: '?range=6h',
    });
    expect(redirectOf('c017', '/', P(''))).toEqual({ pathname: '/hosts/c017', search: '' });
    expect(redirectOf('c017', 'nope/', P(''))).toEqual({ pathname: '/hosts/c017', search: '' });
    expect(sectionOf('logs/')).toBe('logs');
  });

  it('sectionHref drops a stray tab', () => {
    expect(sectionHref('c017', 'overview', P('tab=probes&range=6h'))).toBe('/hosts/c017?range=6h');
    expect(sectionHref('c017', 'logs', P('tab=probes'))).toBe('/hosts/c017/logs');
  });

  it('sectionHref ends with the search, then the hash', () => {
    expect(sectionHref('c017', 'logs', P('range=6h'))).toBe('/hosts/c017/logs?range=6h');
    expect(sectionHref('c017', 'overview', P('range=6h'), 'back-to-production')).toBe(
      '/hosts/c017?range=6h#back-to-production'
    );
    expect(sectionHref('c017', 'probes', P(''))).toBe('/hosts/c017/probes');
  });

  it('sectionTitle is the host, then a middle dot and the label on a sub-page', () => {
    expect(sectionTitle('c017', undefined, true)).toBe('c017');
    expect(sectionTitle('c017', 'logs', true)).toBe('c017 · Logs');
    expect(sectionTitle('c017', 'journal', true)).toBe('c017 · Journal');
    expect(sectionTitle('c017', 'journal', false)).toBe('c017 · Events');
    expect(sectionTitle('c017', 'nope', true)).toBe('c017');
  });
});
