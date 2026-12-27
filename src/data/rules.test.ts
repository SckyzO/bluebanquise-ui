import { describe, expect, it } from 'vitest';
import {
  drainsNode,
  fedState,
  hasHiddenError,
  isStale,
  powerPackState,
  runsOverSsh,
  slurmPackState,
} from './rules';

describe('federated state', () => {
  it('maintenance beats error', () => {
    expect(fedState(['error', 'maintenance'])).toBe('maintenance');
  });

  it('error beats unknown beats ok', () => {
    expect(fedState(['ok', 'unknown', 'error'])).toBe('error');
    expect(fedState(['unknown', 'ok'])).toBe('unknown');
    expect(fedState(['ok', 'ok'])).toBe('ok');
  });

  it('a pack with no opinion does not count', () => {
    expect(fedState(['ok', null])).toBe('ok');
  });

  it('a host no pack knows is unknown', () => {
    expect(fedState([null, null])).toBe('unknown');
    expect(fedState([])).toBe('unknown');
  });
});

describe('stale data', () => {
  it('old data turns grey', () => {
    expect(isStale(0, 60, 180_001)).toBe(true);
    expect(isStale(0, 60, 180_000)).toBe(false);
  });
});

describe('Operation state', () => {
  it('powered off is ok, BMC error is error', () => {
    expect(powerPackState('on', false)).toBe('ok');
    expect(powerPackState('off', false)).toBe('ok');
    expect(powerPackState('bmc', false)).toBe('error');
    expect(powerPackState('unknown', false)).toBe('unknown');
  });

  it('stale Operation data is unknown, even for a powered off host', () => {
    expect(powerPackState('off', true)).toBe('unknown');
    expect(powerPackState('bmc', true)).toBe('unknown');
  });
});

describe('Slurm state', () => {
  it('drained is maintenance, down is error', () => {
    expect(slurmPackState('drain', false)).toBe('maintenance');
    expect(slurmPackState('down', false)).toBe('error');
    expect(slurmPackState('idle', false)).toBe('ok');
    expect(slurmPackState('mix', false)).toBe('ok');
    expect(slurmPackState('alloc', false)).toBe('ok');
  });

  it('stale Slurm data is unknown', () => {
    expect(slurmPackState('idle', true)).toBe('unknown');
    expect(slurmPackState('drain', true)).toBe('unknown');
  });

  it('a host that is not a Slurm node has no opinion, stale or not', () => {
    expect(slurmPackState(null, false)).toBeNull();
    expect(slurmPackState(null, true)).toBeNull();
  });
});

describe('error hidden under maintenance', () => {
  it('an error under maintenance is flagged', () => {
    expect(hasHiddenError('maintenance', ['error', 'maintenance'], false)).toBe(true);
  });

  it('a latched Supervision error under maintenance is flagged', () => {
    expect(hasHiddenError('maintenance', ['maintenance', 'ok', 'maintenance'], true)).toBe(true);
  });

  it('a clean maintenance is not flagged', () => {
    expect(hasHiddenError('maintenance', ['maintenance', 'ok', null], false)).toBe(false);
  });

  it('a visible error is not a hidden one', () => {
    expect(hasHiddenError('error', ['error', 'ok'], true)).toBe(false);
  });
});

describe('on-fail command', () => {
  it('drains a node when it is an scontrol update to a drain state, quoted or not', () => {
    expect(drainsNode('sudo /usr/bin/scontrol update nodename=c001 state=drain reason="x"')).toBe(
      true
    );
    expect(drainsNode('SCONTROL update NodeName=c001 State=DRAIN')).toBe(true);
    expect(drainsNode('scontrol update nodename=c001 state="drain"')).toBe(true);
    expect(drainsNode("scontrol update nodename=c001 state='drain'")).toBe(true);
    expect(drainsNode('scontrol update nodename=c001 state=resume')).toBe(false);
    expect(drainsNode('/bin/notify state=drain')).toBe(false);
  });

  it("drains a node when it calls the Slurm pack's own command to drain, as its README gives it", () => {
    const node = '/usr/lib/bluebanquise/bluebanquise-slurm/bluebanquise-slurm-node';
    expect(
      drainsNode(
        `sudo -n -u slurm ${node} drain "$SUPERVISION_HOST" "supervision: $SUPERVISION_PROBES"`
      )
    ).toBe(true);
    expect(drainsNode(`sudo -n -u slurm "${node}" drain c001 "dmesg"`)).toBe(true);
    expect(drainsNode(`sudo -n -u slurm ${node} resume c001`)).toBe(false);
    expect(drainsNode(`sudo -n -u slurm ${node} status`)).toBe(false);
    // `drain` is the name of a node here, not the action.
    expect(drainsNode(`sudo -n -u slurm ${node} resume drain c001`)).toBe(false);
    expect(drainsNode('/bin/notify drain c001')).toBe(false);
  });
});

describe('where a probe runs', () => {
  it('is the host itself, over SSH, for the ssh_ probes only', () => {
    expect(runsOverSsh('ssh_check_disk_smart')).toBe(true);
    expect(runsOverSsh('check_bmc')).toBe(false);
    expect(runsOverSsh('check_ssh_port')).toBe(false);
  });
});
