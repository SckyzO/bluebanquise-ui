import { describe, expect, it, vi } from 'vitest';
import { drainReasonMax } from '../data/validate';
import type { Actions } from '../data/source';
import {
  CONFIRM_ASKS,
  DIRECT_ASKS,
  NOTE_ASK,
  REASON_ASKS,
  actionToast,
  PROBE_TOOLTIP,
  menuDescription,
  menuLabel,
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
    expect(menuLabel('bootPxe')).toBe('Network (PXE)');
    expect(menuLabel('bootDisk')).toBe('Disk');
    expect(menuLabel('bootBios')).toBe('BIOS setup');
  });

  it('actionToast folds the hosts', () => {
    expect(actionToast('Drain', ['c001', 'c002', 'c003', 'c004'])).toBe('Drain c[001-004]');
  });

  it('each ask sends its pack call as jdoe', () => {
    const act = stub();
    REASON_ASKS.maintStop.send(act, ['c017'], 'done');
    expect(act.maintStop).toHaveBeenCalledWith(['c017'], 'done', 'jdoe');
    DIRECT_ASKS.bootBios.send(act, ['c017']);
    expect(act.power).toHaveBeenCalledWith(['c017'], 'bios', 'jdoe');
    CONFIRM_ASKS.powerOff.send(act, ['c017']);
    expect(act.power).toHaveBeenCalledWith(['c017'], 'off', 'jdoe');
    DIRECT_ASKS.probe.send(act, ['c017']);
    expect(act.probe).toHaveBeenCalledWith(['c017'], 'jdoe');
  });

  it('the drain reason is limited for jdoe', () => {
    expect(REASON_ASKS.drain.max).toBe(drainReasonMax('jdoe'));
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
});
