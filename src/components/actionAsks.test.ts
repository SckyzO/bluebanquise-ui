import { describe, expect, it, vi } from 'vitest';
import { isOwnActionName } from '../data/actionNames';
import { drainReasonMax } from '../data/validate';
import type { Actions } from '../data/source';
import {
  CONFIRM_ASKS,
  DIRECT_ASKS,
  EXPIRE_SILENCE_ASK,
  NOTE_ASK,
  REASON_ASKS,
  SILENCE_ASK,
  TAKE_OUT_ASK,
  actionToast,
  askOf,
  PROBE_TOOLTIP,
  menuDescription,
  menuLabel,
  requestOf,
} from './actionAsks';

const stub = () =>
  ({
    ack: vi.fn(() => 'j1'),
    maintStart: vi.fn(() => 'j1'),
    maintStop: vi.fn(() => 'j1'),
    probe: vi.fn(() => 'j1'),
    drain: vi.fn(() => 'j1'),
    resume: vi.fn(() => 'j1'),
    power: vi.fn(() => 'j1'),
  }) as unknown as Actions;

describe('actionAsks', () => {
  it('menuLabel ends a dialog\'s item with "…"', () => {
    expect(menuLabel('ack')).toBe('Acknowledge error…');
    expect(menuLabel('powerReset')).toBe('Power reset…');
    expect(menuLabel('note')).toBe('Add note…');
    expect(menuLabel('probe')).toBe('Probe now');
    // Every action that changes a node asks a reason (spec §15 item 1): only Probe now does not.
    expect(menuLabel('resume')).toBe('Resume…');
    expect(menuLabel('powerOn')).toBe('Power on…');
    expect(menuLabel('bootPxe')).toBe('Network (PXE)…');
    expect(menuLabel('bootDisk')).toBe('Disk…');
    expect(menuLabel('bootBios')).toBe('BIOS setup…');
  });

  it('askOf finds the ask of each action sent on a pack', () => {
    expect(askOf('drain')).toBe(REASON_ASKS.drain);
    expect(askOf('powerReset')).toBe(CONFIRM_ASKS.powerReset);
    expect(askOf('powerOn')).toBe(DIRECT_ASKS.powerOn);
    expect(askOf('probe')).toBe(DIRECT_ASKS.probe);
  });

  it("a viewer reads the name of every action asked: each is one of BBUI's own", () => {
    const asks = [
      ...Object.values(REASON_ASKS),
      ...Object.values(CONFIRM_ASKS),
      ...Object.values(DIRECT_ASKS),
      TAKE_OUT_ASK,
      SILENCE_ASK,
      EXPIRE_SILENCE_ASK,
    ];
    expect(asks.map((ask) => ask.name).filter((name) => !isOwnActionName(name))).toEqual([]);
  });

  it('actionToast folds the hosts', () => {
    expect(actionToast('Drain', ['c001', 'c002', 'c003', 'c004'])).toBe('Drain c[001-004]');
  });

  it('each ask sends its pack call as jdoe', () => {
    const act = stub();
    REASON_ASKS.maintStop.send(act, ['c017'], 'jdoe', 'done');
    expect(act.maintStop).toHaveBeenCalledWith(['c017'], 'done', 'jdoe');
    DIRECT_ASKS.bootBios.send(act, ['c017'], 'jdoe');
    expect(act.power).toHaveBeenCalledWith(['c017'], 'bios', 'jdoe');
    CONFIRM_ASKS.powerOff.send(act, ['c017'], 'jdoe');
    expect(act.power).toHaveBeenCalledWith(['c017'], 'off', 'jdoe');
    DIRECT_ASKS.probe.send(act, ['c017'], 'jdoe');
    expect(act.probe).toHaveBeenCalledWith(['c017'], 'jdoe');
  });

  it('the drain reason is limited for jdoe', () => {
    expect(REASON_ASKS.drain.max('jdoe')).toBe(drainReasonMax('jdoe'));
  });

  it('the note ask writes to the store: one line of 1000 characters', () => {
    expect(NOTE_ASK.title('c017')).toBe('Add a note to c017');
    expect(NOTE_ASK.text).toBe('A note for the team, kept by BBUI.');
    expect(NOTE_ASK.max).toBe(1000);
  });

  it('describes each action as the names table does, and Probe now by its tooltip', () => {
    expect(menuDescription('ack')).toBe(
      'Clears the latched error. If the problem is still there, the next pass writes a new one.'
    );
    expect(menuDescription('maintStart')).toBe(
      'The probe loop skips this host: no event and no action until it ends.'
    );
    expect(menuDescription('maintStop')).toBe(
      'The probe loop takes the host back: events and actions start again.'
    );
    expect(menuDescription('drain')).toBe('Running jobs finish, no new job starts.');
    expect(menuDescription('resume')).toBe('The node takes jobs again.');
    expect(menuDescription('powerOn')).toBe('Powers the node on through its BMC.');
    expect(menuDescription('powerOff')).toBe('Running jobs on it are killed. Asks first.');
    expect(menuDescription('powerReset')).toBe('Running jobs on it are killed. Asks first.');
    expect(menuDescription('bootPxe')).toBe('Reinstalls the node at its next boot.');
    expect(menuDescription('bootDisk')).toBe('Boots the installed system.');
    expect(menuDescription('bootBios')).toBe('Stops in the firmware setup at the next boot.');
    expect(menuDescription('note')).toBe('A note for the team, kept by BBUI.');
    expect(menuDescription('probe')).toBeNull();
    expect(PROBE_TOOLTIP).toBe("Runs this host's probes now, outside the regular loop.");
  });

  it('on more than one node, a sentence that names its node reads in the plural', () => {
    const many = (key: Parameters<typeof menuDescription>[0]) => menuDescription(key, 2);
    expect(many('ack')).toBe(
      'Clears their latched errors. Where a problem is still there, the next pass writes a new one.'
    );
    expect(many('maintStart')).toBe(
      'The probe loop skips these nodes: no event and no action until it ends.'
    );
    expect(many('maintStop')).toBe(
      'The probe loop takes these nodes back: events and actions start again.'
    );
    expect(many('takeOut')).toBe(
      'Drains them in Slurm, then starts maintenance. Asks a reason first.'
    );
    expect(many('expireSilence')).toBe('Ends the silences on them: their alerts notify again.');
    expect(many('resume')).toBe('These nodes take jobs again.');
    expect(many('powerOn')).toBe('Powers these nodes on through their BMCs.');
    expect(many('powerOff')).toBe('Running jobs on them are killed. Asks first.');
    expect(many('powerReset')).toBe('Running jobs on them are killed. Asks first.');
    expect(many('bootPxe')).toBe('Reinstalls these nodes at their next boot.');
    // The others name no node: the same sentence.
    for (const key of ['drain', 'silence', 'note', 'bootDisk', 'bootBios'] as const) {
      expect(many(key)).toBe(menuDescription(key));
    }
    // One node, the host page's sentences.
    expect(menuDescription('resume', 1)).toBe('The node takes jobs again.');
  });

  it('names and describes Take out of production and Edit inventory', () => {
    expect(menuLabel('takeOut')).toBe('Take out of production…');
    expect(menuDescription('takeOut')).toBe(
      'Drains it in Slurm, then starts maintenance. Asks a reason first.'
    );
    expect(menuLabel('editInventory')).toBe('Edit inventory');
    expect(menuDescription('editInventory')).toBe('Edits this host in the BlueBanquise inventory.');
  });

  it("the take-out ask: the drain's limit, danger, Take out", () => {
    expect(TAKE_OUT_ASK.name).toBe('Take out of production');
    expect(TAKE_OUT_ASK.max('jdoe')).toBe(drainReasonMax('jdoe'));
    expect(TAKE_OUT_ASK.noLeadingDash).toBe(true);
    expect(TAKE_OUT_ASK.danger).toBe(true);
    expect(TAKE_OUT_ASK.confirm).toBe('Take out');
  });

  it("a direct or confirm ask's reason goes to the journal only: the journal's limit", () => {
    expect(DIRECT_ASKS.resume.max).toBe(1000);
    expect(DIRECT_ASKS.powerOn.max).toBe(1000);
    expect(DIRECT_ASKS.bootPxe.max).toBe(1000);
    expect(CONFIRM_ASKS.powerOff.max).toBe(1000);
    expect(CONFIRM_ASKS.powerReset.max).toBe(1000);
    // Probe now asks none.
    expect(DIRECT_ASKS.probe.max).toBeUndefined();
  });

  it('requestOf keeps the reason of every ask, for the journal', () => {
    const act = stub();
    const resume = requestOf(DIRECT_ASKS.resume, ['c017'], 'jdoe', 'fan replaced');
    expect(resume).toMatchObject({ name: 'Resume', hosts: ['c017'], reason: 'fan replaced' });
    resume.send(act);
    expect(act.resume).toHaveBeenCalledWith(['c017'], 'jdoe');
    expect(requestOf(CONFIRM_ASKS.powerReset, ['c017'], 'jdoe', 'hung')).toMatchObject({
      name: 'Power reset',
      reason: 'hung',
    });
    const drain = requestOf(REASON_ASKS.drain, ['c017'], 'jdoe', 'fan');
    expect(drain.reason).toBe('fan');
    drain.send(act);
    expect(act.drain).toHaveBeenCalledWith(['c017'], 'fan', 'jdoe');
    // A caller that asks none sends ''.
    expect(requestOf(DIRECT_ASKS.probe, ['c017'], 'jdoe').reason).toBe('');
  });
});
