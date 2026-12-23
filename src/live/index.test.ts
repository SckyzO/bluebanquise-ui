import { describe, expect, it, vi } from 'vitest';
import type { DataSource } from '../data/source';
import { createLiveSource } from './index';

const NODES = ['c001'];

describe('createLiveSource', () => {
  it('knows nothing yet, and says so of each source', () => {
    const snapshot = createLiveSource().getSnapshot();
    expect(snapshot.hosts).toEqual([]);
    expect(snapshot.alerts).toEqual([]);
    const tiles = Object.values(snapshot.sources);
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) expect(tile).toMatchObject({ state: 'unknown', asOf: 0 });
    const { supervision, operation, slurm } = snapshot.sources;
    for (const pack of [supervision, operation, slurm]) expect(pack.refresh).toBeNull();
    const reads = Object.values(snapshot.reads);
    expect(reads).toHaveLength(6);
    for (const read of reads) expect(read).toEqual({ asOf: null, failure: null });
  });

  it('never changes: the same snapshot, and no listener called', () => {
    vi.useFakeTimers();
    const source = createLiveSource();
    const first = source.getSnapshot();
    const heard = vi.fn();
    const leave = source.subscribe(heard);
    const stop = source.tailLogs({ windowMs: 1, limit: 1 } as never, heard);
    source.setTimeZone('UTC');
    vi.advanceTimersByTime(60_000);
    expect(source.getSnapshot()).toBe(first);
    expect(heard).not.toHaveBeenCalled();
    leave();
    stop();
    vi.useRealTimers();
  });

  it('has no detail of a host', () => {
    expect(createLiveSource().hostDetail('c001')).toBeNull();
  });

  it.each<[string, (source: DataSource) => Promise<unknown>]>([
    ['queryLogs', (s) => s.queryLogs({} as never)],
    ['queryRange', (s) => s.queryRange({} as never)],
    ['queryGpuRange', (s) => s.queryGpuRange({} as never)],
    ['queryGpus', (s) => s.queryGpus({ host: 'c001', start: 0, end: 1 })],
    ['queryJournal', (s) => s.queryJournal({} as never)],
    ['queryThread', (s) => s.queryThread(NODES, 0)],
    ['queryProbeGroups', (s) => s.queryProbeGroups()],
  ])('rejects %s', async (_, query) => {
    await expect(query(createLiveSource())).rejects.toThrow('Not connected yet');
  });

  it('refuses every action and every write', () => {
    const { act, store } = createLiveSource();
    const calls = [...Object.values(act), ...Object.values(store)] as (() => unknown)[];
    expect(calls).toHaveLength(9 + 11);
    for (const call of calls) expect(call).toThrow('BBUI only reads this site');
  });
});
