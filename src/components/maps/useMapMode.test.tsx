import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it } from 'vitest';
import { MAP_CHOICE_KEYS } from '../../app/keptChoice';
import { DEFAULT_MAPS } from '../../config';
import type { Host, ReadState, Snapshot } from '../../data/model';
import { DataSourceProvider } from '../../data/source';
import { makeHosts } from '../../pages/operations/fixtures/ops';
import { createSimulatorSource } from '../../sim';
import { handTicked } from '../../test-ticks';
import { mapsSiteKey } from './modes';
import { useMapMode } from './useMapMode';

const KEY = MAP_CHOICE_KEYS.overview;

/** 1 050 hosts of no Slurm, in 7 groups of 150: more than a map draws one by one. */
const marksOnly = (over: Partial<Host> = {}) =>
  Array.from({ length: 7 }, (_, i) =>
    makeHosts(`n${i}[001-150]`, { group: `fn_${i}`, slurm: null, ...over })
  ).flat();

const racked = () => marksOnly().map((h, i) => ({ ...h, rack: `r${Math.floor(i / 30)}` }));

type Change = (s: Snapshot) => Snapshot;

const withHosts =
  (hosts: Host[]): Change =>
  (s) => ({
    ...s,
    hosts,
    inventory: hosts.map((h) => ({ ...h, ip: null, ibIp: null, bmcIp: null })),
  });

const slurmRead =
  (read: Partial<ReadState>): Change =>
  (s) => ({ ...s, reads: { ...s.reads, slurmSummary: { asOf: null, failure: null, ...read } } });

const noSlurm: Change = (s) => ({
  ...slurmRead({})(s),
  sources: {
    ...s.sources,
    slurm: {
      ...s.sources.slurm,
      asOf: 0,
      failure: { kind: 'absent', message: '', since: 0, count: 2, refusedLogin: false },
    },
  },
});

/** The summary has answered: the hosts are nodes of Slurm from here on. */
const answered =
  (hosts: Host[]): Change =>
  (s) =>
    slurmRead({ asOf: s.now })(withHosts(hosts.map((h) => ({ ...h, slurm: 'idle' })))(s));

function show(...changes: Change[]) {
  const { source, tick } = handTicked(createSimulatorSource());
  const change = (...all: Change[]) => tick((s) => all.reduce((now, one) => one(now), s));
  change(...changes);
  const wrapper = ({ children }: { children: ReactNode }) => (
    <DataSourceProvider source={source}>{children}</DataSourceProvider>
  );
  const { result } = renderHook(() => useMapMode('overview'), { wrapper });
  return {
    view: () => [result.current.modes, result.current.mode],
    tick: (...all: Change[]) => act(() => change(...all)),
  };
}

beforeEach(() => localStorage.clear());

describe('useMapMode with no line of racks', () => {
  it('starts a large site without Slurm in Marks, with no view by rack', () => {
    const page = show(withHosts(marksOnly()), noSlurm);
    expect(page.view()).toEqual([['marks'], 'marks']);
  });

  it('starts it in Racks once a group is too large for marks', () => {
    const hosts = [...marksOnly(), ...makeHosts('big[001-201]', { group: 'fn_big', slurm: null })];
    const page = show(withHosts(hosts), noSlurm);
    expect(page.view()).toEqual([['marks', 'racks', 'bars'], 'racks']);
  });

  it('offers nothing before Slurm has answered, then starts in Racks', () => {
    const page = show(withHosts(racked()), slurmRead({}));
    expect(page.view()).toEqual([[], 'marks']);
    page.tick(answered(racked()));
    expect(page.view()).toEqual([['marks', 'racks', 'bars'], 'racks']);
  });

  it('keeps the view chosen before, for when Slurm has answered', () => {
    const kept = JSON.stringify({ layout: 'bars', site: mapsSiteKey(DEFAULT_MAPS) });
    localStorage.setItem(KEY, kept);
    const page = show(withHosts(racked()), slurmRead({}));
    expect(page.view()).toEqual([[], 'marks']);
    page.tick(answered(racked()));
    expect(page.view()).toEqual([['marks', 'racks', 'bars'], 'bars']);
    expect(localStorage.getItem(KEY)).toBe(kept);
  });

  it('offers what the lines allow once Slurm fails without an answer', () => {
    const failure = {
      kind: 'down' as const,
      message: 'Slurm is down',
      since: 0,
      count: 2,
      refusedLogin: false,
    };
    const page = show(withHosts(racked()), slurmRead({ failure }));
    expect(page.view()).toEqual([['marks'], 'marks']);
  });

  it('starts a small cluster in Hosts without waiting for Slurm', () => {
    const page = show(withHosts(makeHosts('c[01-20]', { slurm: null })), slurmRead({}));
    expect(page.view()).toEqual([['hosts', 'marks'], 'hosts']);
  });
});
