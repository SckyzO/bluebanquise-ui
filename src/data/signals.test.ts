import { describe, expect, it } from 'vitest';
import {
  errorEvent,
  HOUR,
  makeBoard,
  makeHost,
  makeSnapshot,
  NOW,
} from '../pages/operations/fixtures/ops';
import type { Host, Snapshot } from './model';
import { endedKeys, untimedKeys } from './signals';

describe('endedKeys', () => {
  const DMESG = 'check:ssh_check_dmesg_errors';
  const DRAIN = 'slurm:drain:IB link';
  // A pack refreshes every 30 s: what it says is of the last 90 s.
  const SURE = NOW - 90_000;

  /** Whether the failure of `cause` on c001, first seen at `seen`, is over. */
  function isOver(
    cause: string,
    over: Partial<Host>,
    more: Partial<Snapshot> = {},
    seen = NOW - HOUR
  ) {
    const board = makeBoard({ firstSeen: { [`c001|${cause}`]: seen } });
    const ended = endedKeys(makeSnapshot({ hosts: [makeHost('c001', over)], board, ...more }));
    if (ended.length > 0) expect(ended).toEqual([{ key: `c001|${cause}`, at: SURE }]);
    return ended.length > 0;
  }
  const packs = (over: Partial<Host['packs']>) => ({
    packs: { supervision: 'ok', operation: 'ok', slurm: 'ok', ...over } as Host['packs'],
  });
  const error = packs({ supervision: 'error' });

  it('a check ends once it passes, behind another that fails too', () => {
    expect(isOver(DMESG, {})).toBe(true);
    expect(isOver(DMESG, { ...error, failed: ['check_bmc'] })).toBe(true);
    // It still fails, though the other gives the line its name.
    expect(isOver(DMESG, { ...error, failed: ['check_bmc', 'ssh_check_dmesg_errors'] })).toBe(
      false
    );
  });

  it('a check that Supervision did not run ends nothing', () => {
    expect(isOver(DMESG, { ...error, failed: ['ssh'] })).toBe(false);
    expect(isOver('check:ssh', { ...error, failed: ['ssh_check_dmesg_errors'] })).toBe(true);
    expect(isOver(DMESG, packs({ supervision: 'unknown' }))).toBe(false);
    expect(isOver(DMESG, { ...packs({ supervision: 'unknown' }), neverProbed: true })).toBe(false);
    expect(isOver(DMESG, packs({ supervision: 'maintenance' }))).toBe(false);
  });

  it('a check that passes goes on while the error it latched waits for an acknowledge', () => {
    const latched = { ...error, latched: true };
    expect(isOver(DMESG, latched)).toBe(false);
    expect(isOver('check:latched', latched)).toBe(false);
    expect(isOver('check:latched', {})).toBe(true);
    const by = (check: string) => ({ events: [errorEvent('c001', NOW - 2 * HOUR, [check])] });
    expect(isOver(DMESG, latched, by('ssh_check_dmesg_errors'))).toBe(false);
    // Another check latched it.
    expect(isOver(DMESG, latched, by('check_bmc'))).toBe(true);
  });

  it('a check that was not checked goes on: nothing says that it passes', () => {
    const notChecked = ['ssh_check_dmesg_errors'];
    expect(isOver(DMESG, { notChecked })).toBe(false);
    expect(isOver(DMESG, { ...error, failed: ['check_bmc'], notChecked })).toBe(false);
    // Another check latched the error.
    const events = [errorEvent('c001', NOW - 2 * HOUR, ['check_bmc'])];
    expect(isOver(DMESG, { ...error, latched: true, notChecked }, { events })).toBe(false);
    expect(isOver('check:check_bmc', { notChecked })).toBe(true);
  });

  it('a check that passes beside one that fails goes on until the list tells what is latched', () => {
    // The summary names what fails alone: whether an error is latched, the list says.
    const beside = { ...error, failed: ['check_bmc'] };
    const readAt = (asOf: number | null) => {
      const { reads } = makeSnapshot();
      return { reads: { ...reads, supervisionHosts: { asOf, failure: null } } };
    };
    for (const cause of [DMESG, 'check:latched']) {
      expect(isOver(cause, beside, readAt(null))).toBe(false);
      // Read before the check was seen to fail: the error may have latched since.
      expect(isOver(cause, beside, readAt(NOW - HOUR))).toBe(false);
      expect(isOver(cause, beside, readAt(NOW - HOUR + 1))).toBe(true);
    }
    // With nothing that fails, the summary says by itself that nothing is latched, and not whether the
    // check was run.
    expect(isOver('check:latched', {}, readAt(null))).toBe(true);
    expect(isOver(DMESG, {}, readAt(null))).toBe(false);
  });

  it('a check goes on while the list may not be of the pass that the summary tells', () => {
    const inList = (failed: string[], isOlder: boolean) => ({
      otherPasses: new Map([['c001', { failed, isOlder }]]),
    });
    // The pass since may not have checked it: the list of that one says.
    expect(isOver(DMESG, {}, inList(['ssh_check_dmesg_errors'], true))).toBe(false);
    expect(isOver(DMESG, {}, inList([], true))).toBe(false);
    // It failed again since the summary.
    expect(isOver(DMESG, {}, inList(['ssh_check_dmesg_errors'], false))).toBe(false);
    expect(isOver(DMESG, {}, inList(['ssh'], false))).toBe(false);
    // The newer pass has run it, and it passes there too.
    expect(isOver(DMESG, {}, inList(['check_bmc'], false))).toBe(true);
  });

  it('a drain or a down ends when the node is back in Slurm, whatever its reason became', () => {
    expect(isOver(DRAIN, { slurm: 'idle' })).toBe(true);
    expect(isOver('slurm:down:Not responding', { slurm: 'resuming' })).toBe(true);
    expect(isOver(DRAIN, { slurm: 'drain', slurmReason: '' })).toBe(false);
    expect(isOver(DRAIN, { slurm: 'down' })).toBe(false);
    // Slurm does not name the node, or says nothing fresh of it.
    expect(isOver(DRAIN, { slurm: null })).toBe(false);
    expect(isOver(DRAIN, { slurm: 'idle', ...packs({ slurm: 'unknown' }) })).toBe(false);
  });

  it('is not said of a key that another page may have seen since the pack was read', () => {
    expect(isOver(DMESG, {}, {}, SURE)).toBe(false);
    expect(isOver(DMESG, {}, {}, SURE - 1)).toBe(true);
  });

  it('is not said of a host that the inventory has no more', () => {
    expect(isOver(DMESG, {}, { hosts: [makeHost('c002')] })).toBe(false);
  });
});

describe('untimedKeys', () => {
  const keysOf = (host: Partial<Host>, held: string[], more: Partial<Snapshot> = {}) => {
    const error = { supervision: 'error', operation: 'ok', slurm: 'ok' } as Host['packs'];
    const firstSeen = Object.fromEntries(held.map((cause) => [`c001|${cause}`, NOW - HOUR]));
    return untimedKeys(
      makeSnapshot({
        hosts: [makeHost('c001', { packs: error, ...host })],
        board: makeBoard({ firstSeen }),
        ...more,
      })
    );
  };
  const BMC = 'check:check_bmc';
  const SERVICES = 'check:ssh_check_services';
  const failed = ['check_bmc', 'ssh_check_services', 'ssh_check_fs_usage'];

  it('has the first check that fails, and the others whose time is kept already', () => {
    expect(keysOf({ failed }, [])).toEqual([`c001|${BMC}`]);
    expect(keysOf({ failed }, [SERVICES])).toEqual([`c001|${BMC}`, `c001|${SERVICES}`]);
    // Once it passes, nothing keeps it.
    expect(keysOf({ failed: ['check_bmc'] }, [SERVICES])).toEqual([`c001|${BMC}`]);
  });

  it('keeps the time of the others when the first has its own', () => {
    const events = [errorEvent('c001', NOW - 2 * HOUR, ['check_bmc'])];
    expect(keysOf({ failed }, [BMC, SERVICES], { events })).toEqual([`c001|${SERVICES}`]);
  });

  it('keeps none of a pack with no fresh data', () => {
    const packs = { supervision: 'unknown', operation: 'ok', slurm: 'ok' } as Host['packs'];
    expect(keysOf({ failed, packs }, [BMC, SERVICES])).toEqual([]);
  });
});
