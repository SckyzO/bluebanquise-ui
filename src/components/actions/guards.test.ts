import { describe, expect, it } from 'vitest';
import {
  ADMIN_ONLY,
  BATCH_GAP_MS,
  BATCH_SIZE,
  TYPED_COUNT_ABOVE,
  adminOnly,
  batchText,
  batchesOf,
  isPowerChange,
  needsTypedCount,
  OPERATOR_NEEDED,
  roleRefusal,
} from './guards';

const names = (n: number) =>
  Array.from({ length: n }, (_, i) => `c${String(i + 1).padStart(3, '0')}`);
/** The inventory's order of `hosts`: rack by rack, as the snapshot lists them. */
const orderOf = (hosts: string[]) => new Map(hosts.map((name, i) => [name, i]));

describe('guards', () => {
  it('the maintainer fixed them: above 16 nodes, 8 a batch, 10 s apart', () => {
    expect(TYPED_COUNT_ABOVE).toBe(16);
    expect(BATCH_SIZE).toBe(8);
    expect(BATCH_GAP_MS).toBe(10_000);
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

  it('8 nodes are one batch, 9 two, 96 twelve, in inventory order', () => {
    const inventory = names(96);
    const order = orderOf(inventory);
    expect(batchesOf('powerOff', names(8), order)).toEqual([names(8)]);

    // Picked out of order: the batches go rack by rack all the same.
    const nine = names(9).reverse();
    expect(batchesOf('powerOn', nine, order)).toEqual([names(8), ['c009']]);

    const all = batchesOf('powerReset', [...inventory].reverse(), order);
    expect(all).toHaveLength(12);
    expect(all.every((batch) => batch.length === 8)).toBe(true);
    expect(all.flat()).toEqual(inventory);
  });

  it('Next boot is never batched', () => {
    const inventory = names(96);
    const hosts = [...inventory].reverse();
    expect(batchesOf('bootPxe', hosts, orderOf(inventory))).toEqual([hosts]);
    expect(batchesOf('drain', hosts, orderOf(inventory))).toEqual([hosts]);
  });

  it('batchText for 3 and 12 batches', () => {
    expect(batchText(12)).toBe(
      'In 12 batches of 8, 10 s apart: about 2 minutes. Keep this tab open until the last batch is sent. Batches cannot be stopped once started.'
    );
    expect(batchText(3)).toBe(
      'In 3 batches of 8, 10 s apart: about 20 seconds. Keep this tab open until the last batch is sent. Batches cannot be stopped once started.'
    );
    expect(batchText(7)).toMatch(/: about 1 minute\. /);
  });
});
