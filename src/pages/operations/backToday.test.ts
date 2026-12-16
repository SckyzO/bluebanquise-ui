import { describe, expect, it } from 'vitest';
import { DEFAULT_OPERATIONS } from '../../config';
import { startOfDay } from '../../data/day';
import type { Host } from '../../data/model';
import { createSimulatorSource } from '../../sim';
import { createWorld } from '../../sim/world';
import { backRowsOf, medianOut } from './backToday';
import { makeReturn, type BoardReturn } from './fixtures/back';
import {
  HOUR,
  MINUTE,
  NOW,
  makeBoard,
  makeHost,
  makeHosts,
  makeSnapshot,
  opsOf,
  seededOps,
} from './fixtures/ops';
import { itemsOf } from './issues';
import type { BackRow } from './types';

// Midnight of NOW's day: 09:00 UTC, so 9 hours before.
const TODAY = startOfDay(NOW, 'UTC');

// The rows of these returns over these hosts, every pack fresh, since midnight.
function rows(
  back: BoardReturn[],
  {
    hosts = makeHosts('c[001-004]'),
    inItem = [],
    from = TODAY,
  }: { hosts?: Host[]; inItem?: string[]; from?: number } = {}
): BackRow[] {
  return backRowsOf(makeBoard({ back }), makeSnapshot({ hosts }), new Set(inItem), from);
}

describe('backRowsOf', () => {
  it('an entry today on hosts in production counts', () => {
    const back = makeReturn({
      id: 'j-7',
      hosts: ['c001', 'c002'],
      action: 'End maintenance',
      by: 'mlefevre',
      at: NOW - 3 * HOUR,
      outSince: NOW - 27 * HOUR,
      text: 'DIMM A1 swapped',
      title: 'DIMM A1 swapped',
    });
    expect(rows([back])).toEqual([
      {
        key: 'back:j-7',
        hosts: ['c001', 'c002'],
        title: 'DIMM A1 swapped',
        by: 'mlefevre',
        at: NOW - 3 * HOUR,
        outSince: NOW - 27 * HOUR,
      },
    ]);
  });

  it("yesterday's is left out", () => {
    const lastNight = makeReturn({ id: 'j-2', hosts: ['c002'], at: TODAY - 10 * MINUTE });
    const midnight = makeReturn({ id: 'j-3', hosts: ['c003'], at: TODAY });
    // The board holds yesterday's too when the last visit was yesterday: its window is the wider.
    expect(rows([midnight, lastNight]).map((r) => r.key)).toEqual(['back:j-3']);
    // From the visit, yesterday's counts.
    expect(rows([midnight, lastNight], { from: NOW - 16 * HOUR }).map((r) => r.key)).toEqual([
      'back:j-3',
      'back:j-2',
    ]);
  });

  it('a host in an item is left out', () => {
    const both = makeReturn({ id: 'j-5', hosts: ['c001', 'c002'] });
    const alone = makeReturn({ id: 'j-4', hosts: ['c003'], at: NOW - 2 * HOUR });
    // A row left with no node is no row.
    expect(rows([both, alone], { inItem: ['c002', 'c003'] })).toEqual([
      expect.objectContaining({ key: 'back:j-5', hosts: ['c001'] }),
    ]);
  });

  it('a node out of production now, or whose state is unknown, is left out', () => {
    const hosts = [
      makeHost('c001'),
      // In maintenance again, or drained since it came back.
      makeHost('c002', { packs: { supervision: 'maintenance', operation: 'ok', slurm: 'ok' } }),
      makeHost('c003', {
        packs: { supervision: 'ok', operation: 'ok', slurm: 'maintenance' },
        slurm: 'drain',
      }),
      // Supervision says nothing fresh of it.
      makeHost('c004', { packs: { supervision: 'unknown', operation: 'ok', slurm: 'ok' } }),
    ];
    // c005 is not in the inventory any more.
    const back = makeReturn({ hosts: ['c001', 'c002', 'c003', 'c004', 'c005'] });
    expect(rows([back], { hosts }).map((r) => r.hosts)).toEqual([['c001']]);
    // A stale Slurm makes its nodes' state unknown.
    const staleSlurm = makeSnapshot({ hosts });
    staleSlurm.sources.slurm = { ...staleSlurm.sources.slurm, asOf: 0 };
    expect(backRowsOf(makeBoard({ back: [back] }), staleSlurm, new Set(), TODAY)).toEqual([]);
  });

  it('picks End maintenance and Resume by name, whatever the kind', () => {
    const back = [
      // A plan's ending writes its End maintenance as a plan entry.
      makeReturn({ id: 'j-9', kind: 'plan', action: 'End maintenance', hosts: ['c001'] }),
      makeReturn({ id: 'j-8', action: 'Resume', hosts: ['c002'] }),
      makeReturn({ id: 'j-6', action: 'Start maintenance', hosts: ['c003'] }),
      makeReturn({ id: 'j-5', kind: 'note', action: null, hosts: ['c004'] }),
    ];
    expect(rows(back).map((r) => r.key)).toEqual(['back:j-9', 'back:j-8']);
  });

  it('a host in two entries counts once, in the newer', () => {
    const back = [
      makeReturn({ id: 'j-9', hosts: ['c001'], at: NOW - 30 * MINUTE }),
      makeReturn({ id: 'j-8', hosts: ['c001', 'c002'], at: NOW - 2 * HOUR }),
      // Every node of it came back again later: no row.
      makeReturn({ id: 'j-7', hosts: ['c002'], at: NOW - 3 * HOUR }),
    ];
    expect(rows(back).map((r) => [r.key, r.hosts])).toEqual([
      ['back:j-9', ['c001']],
      ['back:j-8', ['c002']],
    ]);
  });

  it("the title is null for a viewer's board", () => {
    const back = makeReturn({ id: 'j-3', text: null, title: null });
    expect(rows([back])).toEqual([expect.objectContaining({ key: 'back:j-3', title: null })]);
  });

  it('out time, and null when unknown', () => {
    const back = [
      makeReturn({ id: 'j-2', hosts: ['c001'], at: NOW - HOUR, outSince: NOW - 4 * HOUR }),
      makeReturn({ id: 'j-1', hosts: ['c002'], at: NOW - 2 * HOUR, outSince: null }),
    ];
    const [known, unknown] = rows(back);
    expect(known!.at - known!.outSince!).toBe(3 * HOUR);
    expect(unknown!.outSince).toBeNull();
  });

  it('the seeded world brings c088 and c122 back today', () => {
    const { snapshot, board, details } = seededOps();
    const items = itemsOf(snapshot, board, details, DEFAULT_OPERATIONS);
    const inItem = new Set(items.flatMap((i) => i.hosts));
    const back = backRowsOf(board, snapshot, inItem, TODAY);
    expect(back.map((r) => [r.hosts, r.title, r.by, r.at, r.outSince])).toEqual([
      [['c088'], 'Fan replaced', 'alice', NOW - 40 * MINUTE, NOW - 3 * HOUR - 52 * MINUTE],
      [['c122'], 'DIMM A1 swapped', 'mlefevre', NOW - 3 * HOUR - 15 * MINUTE, NOW - 27 * HOUR],
    ]);
    // c122's End maintenance and Resume share a time: one row, the Resume's, which the store lists
    // first as the later write.
    expect(board.back.map((e) => [e.hosts, e.action])).toEqual([
      [['c088'], 'Resume'],
      [['c122'], 'Resume'],
      [['c122'], 'End maintenance'],
    ]);
    expect(back.map((r) => r.key)).toEqual([
      `back:${board.back[0]!.id}`,
      `back:${board.back[1]!.id}`,
    ]);
  });

  it('a viewer gets the seeded rows with no title', () => {
    const source = createSimulatorSource(createWorld(NOW));
    source.director.setIdentity({ user: 'jdoe', role: 'viewer' });
    const { snapshot, board } = opsOf(source);
    expect(backRowsOf(board, snapshot, new Set(), TODAY).map((r) => [r.hosts, r.title])).toEqual([
      [['c088'], null],
      [['c122'], null],
    ]);
  });
});

describe('medianOut', () => {
  // A row out for `ms`, null when its time out is unknown.
  const row = (ms: number | null, i: number): BackRow => ({
    key: `back:j-${i}`,
    hosts: [`c00${i}`],
    title: null,
    by: 'alice',
    at: NOW,
    outSince: ms === null ? null : NOW - ms,
  });
  const median = (outs: (number | null)[]) => medianOut(outs.map(row));

  it('the median', () => {
    expect(median([3 * HOUR, HOUR, 2 * HOUR])).toBe(2 * HOUR);
    // An even count takes the middle of the two middle ones.
    expect(median([4 * HOUR, HOUR, 2 * HOUR, 3 * HOUR])).toBe(2.5 * HOUR);
    // The rows with no time out are not counted.
    expect(median([null, HOUR, null, 3 * HOUR, 2 * HOUR])).toBe(2 * HOUR);
    expect(median([null])).toBeNull();
    expect(median([])).toBeNull();
  });
});
