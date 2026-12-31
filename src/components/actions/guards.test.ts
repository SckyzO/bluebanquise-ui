import { describe, expect, it } from 'vitest';
import {
  ADMIN_ONLY,
  ASK_AFTER_MS,
  BATCH_GAP_MS,
  LARGE_POWER_CHANGE,
  POWER_PACE,
  TYPED_COUNT_ABOVE,
  adminOnly,
  batchesOf,
  dueNow,
  inOneRequest,
  isPowerChange,
  jobWaitMs,
  needsTypedCount,
  OPERATOR_NEEDED,
  powerWarning,
  racksOf,
  roleRefusal,
} from './guards';
import { fold } from '../../data/nodeset';

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
/** Racks of `size` neighbours: c001 to c072 in r1, and so on. */
const rackedBy = (hosts: string[], size: number) =>
  new Map(hosts.map((name, i) => [name, `r${Math.floor(i / size) + 1}`]));
const NO_RACKS = new Map<string, string>();
/** How many of `hosts` each batch has. */
const shares = (batches: string[][], hosts: string[]) => {
  const set = new Set(hosts);
  return batches.map((batch) => batch.filter((h) => set.has(h)).length);
};

describe('guards', () => {
  it('above 16 nodes the count, above 50 the warning, 300 nodes a minute, parts of 200', () => {
    expect(TYPED_COUNT_ABOVE).toBe(16);
    expect(LARGE_POWER_CHANGE).toBe(50);
    expect(BATCH_GAP_MS).toBe(10_000);
    expect(POWER_PACE).toEqual({ onPerMinute: 300, resetPerMinute: 300, offPerPart: 200 });
  });

  it('16 needs no count, 17 does, a note never', () => {
    expect(needsTypedCount('drain', 16)).toBe(false);
    expect(needsTypedCount('drain', 17)).toBe(true);
    expect(needsTypedCount('bootPxe', 17)).toBe(true);
    expect(needsTypedCount('takeOut', 96)).toBe(true);
    expect(needsTypedCount('note', 96)).toBe(false);
  });

  it('a power change is on, off or reset; the admin has it on two nodes or more', () => {
    expect(isPowerChange('powerOn')).toBe(true);
    expect(isPowerChange('powerOff')).toBe(true);
    expect(isPowerChange('powerReset')).toBe(true);
    expect(isPowerChange('bootPxe')).toBe(false);
    expect(isPowerChange('drain')).toBe(false);
    expect(adminOnly('powerReset', 1)).toBe(false);
    expect(adminOnly('powerReset', 2)).toBe(true);
    expect(adminOnly('powerOn', 2)).toBe(true);
    // Next boot device stays open to operators on any number of nodes.
    expect(adminOnly('bootDisk', 96)).toBe(false);
    expect(adminOnly('drain', 96)).toBe(false);
  });

  it('the role at send: a viewer sends nothing, an operator no power change on two nodes', () => {
    expect(OPERATOR_NEEDED).toBe('Operator role needed.');
    expect(roleRefusal('viewer', 'probe', 1)).toBe(OPERATOR_NEEDED);
    expect(roleRefusal('viewer', 'note', 1)).toBe(OPERATOR_NEEDED);
    expect(roleRefusal('operator', 'powerOn', 1)).toBeNull();
    expect(roleRefusal('operator', 'powerOn', 2)).toBe(ADMIN_ONLY);
    expect(roleRefusal('operator', 'powerReset', 96)).toBe(ADMIN_ONLY);
    expect(roleRefusal('operator', 'bootPxe', 96)).toBeNull();
    expect(roleRefusal('operator', 'probe', 96)).toBeNull();
    expect(roleRefusal('admin', 'powerReset', 96)).toBeNull();
  });

  it('no other action is ever batched: one call, as given', () => {
    const hosts = names(488).reverse();
    for (const key of ['bootPxe', 'drain', 'takeOut'] as const) {
      expect(batchesOf(key, hosts, rackedBy(names(488), 72))).toEqual([hosts]);
    }
  });
});

describe('batchesOf', () => {
  const sizes = (key: 'powerOn' | 'powerReset' | 'powerOff', n: number) =>
    batchesOf(key, names(n), rackedBy(names(n), 32)).map((batch) => batch.length);

  it.each(['powerOn', 'powerReset'] as const)('%s: batches of 50', (key) => {
    expect(sizes(key, 1)).toEqual([1]);
    expect(sizes(key, 50)).toEqual([50]);
    expect(sizes(key, 51)).toEqual([50, 1]);
    expect(sizes(key, 488)).toEqual([...Array.from({ length: 9 }, () => 50), 38]);
  });

  it('off: parts of 200, in the order of the names', () => {
    expect(sizes('powerOff', 200)).toEqual([200]);
    expect(sizes('powerOff', 488)).toEqual([200, 200, 88]);
    const parts = batchesOf('powerOff', names(488).reverse(), rackedBy(names(488), 32));
    expect(parts.flat()).toEqual(names(488));
    // n9 before n10: names of different lengths too.
    const short = Array.from({ length: 201 }, (_, i) => `n${i + 1}`);
    expect(batchesOf('powerOff', [...short].reverse(), NO_RACKS).flat()).toEqual(short);
  });

  it('every host is in one batch, once, whatever the order it was picked in', () => {
    const inventory = names(488);
    const batches = batchesOf('powerReset', [...inventory].reverse(), rackedBy(inventory, 32));
    expect(batches).toEqual(batchesOf('powerReset', inventory, rackedBy(inventory, 32)));
    expect(batches.flat().sort()).toEqual(inventory);
  });

  it('5400 nodes in 75 racks: no batch has two nodes of one rack', () => {
    const hosts = Array.from({ length: 5400 }, (_, i) => `c${String(i + 1).padStart(4, '0')}`);
    const racks = rackedBy(hosts, 72);
    const batches = batchesOf('powerOn', hosts, racks);
    expect(batches).toHaveLength(108);
    for (const batch of batches) {
      expect(new Set(batch.map((h) => racks.get(h))).size).toBe(batch.length);
    }
  });

  it('a small rack and a big one end together', () => {
    const hosts = names(120);
    const small = hosts.slice(0, 40);
    const racks = new Map(hosts.map((h, i) => [h, i < 40 ? 'small' : 'big']));
    const [first, second, last] = shares(batchesOf('powerOn', hosts, racks), small);
    expect([16, 17]).toContain(first);
    expect([16, 17]).toContain(second);
    expect([6, 7]).toContain(last);
  });

  it('the hosts with no rack are spread as one rack is', () => {
    const hosts = names(100);
    const none = hosts.slice(0, 10);
    const racks = new Map(hosts.map((h, i) => [h, i < 10 ? '' : `r${i % 3}`]));
    expect(shares(batchesOf('powerReset', hosts, racks), none)).toEqual([5, 5]);
  });

  it('a host that the inventory does not have goes too, spread with the ones with no rack', () => {
    const known = names(90);
    const unknown = Array.from({ length: 10 }, (_, i) => `x${i}`);
    const batches = batchesOf('powerOn', [...unknown, ...known], rackedBy(known, 30));
    expect(shares(batches, unknown)).toEqual([5, 5]);
  });

  it('racksOf keeps the order of the inventory, and the hosts with no rack', () => {
    const racks = racksOf([
      { name: 'c2', rack: 'r1' },
      { name: 'm1', rack: null },
      { name: 'c1', rack: 'r1' },
    ]);
    expect([...racks]).toEqual([
      ['c2', 'r1'],
      ['m1', ''],
      ['c1', 'r1'],
    ]);
  });
});

describe('powerWarning', () => {
  const warningFor = (key: 'powerOn' | 'powerReset' | 'powerOff', n: number) =>
    powerWarning(key, batchesOf(key, names(n), NO_RACKS));

  it('nothing for 50 nodes, nor for another action', () => {
    expect(warningFor('powerReset', 50)).toBeNull();
    expect(warningFor('powerOff', 50)).toBeNull();
    expect(powerWarning('drain', [names(488)])).toBeNull();
  });

  it.each(['powerOn', 'powerReset'] as const)('488 nodes, %s', (key) => {
    expect(warningFor(key, 488)).toEqual([
      '488 nodes in 10 batches of 50, one every 10 s: about 2 minutes, more if the BMCs are slow.',
      'They draw power and boot from the network together: the racks and the boot servers must take it.',
      'Keep this tab open and in view until the last batch is sent.',
      'You can stop what is left.',
    ]);
  });

  it('488 nodes off', () => {
    expect(warningFor('powerOff', 488)).toEqual([
      '488 nodes in 3 parts of 200, each once the one before has ended: the time shows after the first part.',
      'The load of the room drops as fast.',
      'Keep this tab open and in view until the last part is sent.',
      'You can stop what is left.',
    ]);
  });

  it('51 to 200 nodes off are one request, which nothing stops', () => {
    for (const n of [51, 200]) {
      expect(warningFor('powerOff', n)).toEqual([
        `${n} nodes in one request, at the pace of the Operation pack.`,
        'The load of the room drops as fast.',
        'Nothing can stop it once it is sent.',
      ]);
    }
  });

  it('a small set in several batches has it too: the tab must stay open', () => {
    const three = [names(8), names(16).slice(8), names(20).slice(16)];
    expect(powerWarning('powerReset', three)).toEqual([
      '20 nodes in 3 batches of 8, one every 10 s: about 20 seconds, more if the BMCs are slow.',
      'They draw power and boot from the network together: the racks and the boot servers must take it.',
      'Keep this tab open and in view until the last batch is sent.',
      'You can stop what is left.',
    ]);
  });

  it('writes the thousands as the pages do', () => {
    expect(warningFor('powerReset', 10_000)![0]).toBe(
      '10\u00a0000 nodes in 200 batches of 50, one every 10 s: about 33 minutes, more if the BMCs are slow.'
    );
  });
});

describe('the pace', () => {
  it('a job is waited for 1.2 s a node, a minute at least', () => {
    expect(jobWaitMs(1)).toBe(60_000);
    expect(jobWaitMs(50)).toBe(60_000);
    expect(jobWaitMs(200)).toBe(240_000);
  });

  it('dueNow: one more for each 10 s late, a minute of the pace at most, none past 5 minutes', () => {
    expect(dueNow(0)).toBe(1);
    expect(dueNow(9_999)).toBe(1);
    expect(dueNow(10_000)).toBe(2);
    expect(dueNow(49_999)).toBe(5);
    expect(dueNow(50_000)).toBe(6);
    expect(dueNow(4 * 60_000)).toBe(6);
    expect(dueNow(ASK_AFTER_MS)).toBe(6);
    expect(dueNow(ASK_AFTER_MS + 1)).toBe(0);
  });

  it('10000 nodes in 139 racks: at least 3 batches fit in the 1000 characters of a request', () => {
    const hosts = Array.from({ length: 10_000 }, (_, i) => `c${String(i + 1).padStart(5, '0')}`);
    const batches = batchesOf('powerReset', hosts, rackedBy(hosts, 72));
    for (let i = 0; i < batches.length; i += 6) {
      const due = batches.slice(i, i + 6);
      const n = inOneRequest(due);
      expect(n).toBeGreaterThanOrEqual(Math.min(3, due.length));
      expect(fold(due.slice(0, n).flat()).length).toBeLessThanOrEqual(1000);
    }
  });

  it('a batch goes even when its names alone are too long', () => {
    const long = Array.from({ length: 50 }, (_, i) => `node-${'x'.repeat(40)}-${i}-ib`);
    expect(inOneRequest([long, long])).toBe(1);
  });
});
