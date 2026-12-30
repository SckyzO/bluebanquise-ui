import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { fold } from '../../data/nodeset';
import { makeHost, makeHosts } from '../operations/fixtures/ops';
import { reasonRows } from './reasons';

const HOUR = 3_600_000;
const NOW = 1_800_000_000_000;

const node = (name: string, slurm: Host['slurm'], slurmReason: string, over: Partial<Host> = {}) =>
  makeHost(name, { slurm, slurmReason, slurmReasonAt: NOW, ...over });
/** The 32 nodes of rack r05: `reasonOf` gives why each is down, null for one that works. */
const r05 = (reasonOf: (i: number) => string | null) =>
  makeHosts('c[129-160]', { rack: 'r05' }).map((h, i): Host => {
    const reason = reasonOf(i);
    return reason === null
      ? { ...h, slurm: 'idle' }
      : { ...h, slurm: 'down', slurmReason: reason, slurmReasonAt: NOW };
  });

/** The rows as "state reason [rack] by nodes". */
const said = (hosts: Host[]) =>
  reasonRows(hosts, 75).map((r) => [r.state, r.reason, r.rack, r.by.join(' and '), fold(r.hosts)]);

describe('reasonRows', () => {
  it('has one row for a reason that two people wrote, with both names', () => {
    expect(
      said([node('c001', 'drain', '[jdoe] DIMM swap'), node('c002', 'drain', '[alice] DIMM swap')])
    ).toEqual([['drain', 'DIMM swap', null, 'alice and jdoe', 'c[001-002]']]);
  });

  it('keeps apart the drained and the down nodes of one reason, down first', () => {
    expect(
      said([node('c001', 'drain', '[jdoe] DIMM swap'), node('c002', 'down', '[jdoe] DIMM swap')])
    ).toEqual([
      ['down', 'DIMM swap', null, 'jdoe', 'c002'],
      ['drain', 'DIMM swap', null, 'jdoe', 'c001'],
    ]);
  });

  it('gives a whole rack that is down its own row, from more than 75 % of it', () => {
    const lone = node('c200', 'down', 'Not responding', { rack: 'r07' });
    const others = makeHosts('c[193-199]', { rack: 'r07', slurm: 'idle' });
    expect(said([...r05((i) => (i < 25 ? 'Not responding' : null)), ...others, lone])).toEqual([
      ['down', 'Not responding', 'r05', 'Slurm', 'c[129-153]'],
      ['down', 'Not responding', null, 'Slurm', 'c200'],
    ]);
    expect(said([...r05((i) => (i < 24 ? 'Not responding' : null)), ...others, lone])).toEqual([
      ['down', 'Not responding', null, 'Slurm', 'c[129-152,200]'],
    ]);
  });

  it('says a rack that is down for two reasons once, by the most frequent', () => {
    expect(said(r05((i) => (i < 20 ? 'Not responding' : 'disk')))).toEqual([
      ['down', 'Not responding', 'r05', 'Slurm', 'c[129-160]'],
    ]);
  });

  it('leaves the drained nodes of a rack that is down in the row of their reason', () => {
    const hosts = r05(() => 'Not responding');
    hosts[0] = { ...hosts[0]!, slurm: 'drain', slurmReason: '[jdoe] DIMM swap' };
    expect(said(hosts)).toEqual([
      ['down', 'Not responding', 'r05', 'Slurm', 'c[130-160]'],
      ['drain', 'DIMM swap', null, 'jdoe', 'c129'],
    ]);
  });

  it('never calls a rack of one host whole', () => {
    expect(said([node('c330', 'down', 'Not responding', { rack: 'r11' })])).toEqual([
      ['down', 'Not responding', null, 'Slurm', 'c330'],
    ]);
  });

  it('says the failed probes as Now does, whatever their order', () => {
    const dmesg = 'supervision: ssh_check_dmesg_errors';
    expect(said([node('c001', 'drain', dmesg), node('c002', 'drain', dmesg)])).toEqual([
      ['drain', 'Kernel errors (dmesg)', null, 'Supervision', 'c[001-002]'],
    ]);
    expect(
      said([
        node('c001', 'drain', 'supervision: ssh_check_dmesg_errors, drift'),
        node('c002', 'drain', '[supervision] drift,ssh_check_dmesg_errors'),
      ])
    ).toEqual([
      [
        'drain',
        'Kernel errors (dmesg), Matches the inventory (drift)',
        null,
        'Supervision',
        'c[001-002]',
      ],
    ]);
  });

  it('has a row for the nodes with no reason, by Slurm', () => {
    expect(said([node('c001', 'drain', '')])).toEqual([['drain', '', null, 'Slurm', 'c001']]);
  });

  it('counts as down a drained node that no longer answers, but not in a maintenance', () => {
    const silent = node('c001', 'drain', '[jdoe] DIMM swap', { notResponding: true });
    expect(said([silent])).toEqual([['down', 'DIMM swap', null, 'jdoe', 'c001']]);
    const packs = { ...silent.packs, supervision: 'maintenance' as const };
    expect(said([{ ...silent, packs }])[0]![0]).toBe('drain');
  });

  it('lists only what Slurm keeps out', () => {
    expect(
      said([
        node('c001', 'idle', ''),
        node('c002', 'resuming', '[jdoe] DIMM swap'),
        node('c003', 'idle', '', { notResponding: true }),
        node('io01', null, ''),
      ])
    ).toEqual([]);
  });

  it('puts the most nodes first, then goes by reason', () => {
    expect(
      said([
        node('c001', 'drain', 'b'),
        node('c002', 'drain', 'a'),
        node('c003', 'drain', 'c'),
        node('c004', 'drain', 'c'),
        node('c005', 'down', 'z'),
      ]).map(([, reason]) => reason)
    ).toEqual(['z', 'c', 'a', 'b']);
  });

  it('gives the newest and the oldest, without the nodes that have no date', () => {
    const at = (name: string, slurmReasonAt: number | null) =>
      node(name, 'drain', 'a', { slurmReasonAt });
    const [row] = reasonRows([at('c001', NOW - HOUR), at('c002', null), at('c003', NOW)], 75);
    expect(row).toMatchObject({ newest: NOW, oldest: NOW - HOUR });
    expect(reasonRows([at('c001', null)], 75)[0]).toMatchObject({ newest: null, oldest: null });
  });

  it('names the racks that the nodes fill, and none when one is elsewhere', () => {
    const racks = ['r601', 'r602'].flatMap((rack, i) =>
      makeHosts(`c[${100 * i + 101}-${100 * i + 132}]`, {
        rack,
        slurm: 'drain',
        slurmReason: '[alice] CDU 6 replacement',
      })
    );
    const lone = node('c001', 'drain', '[alice] CDU 6 replacement', { rack: 'r01' });
    const others = makeHosts('c[002-009]', { rack: 'r01', slurm: 'idle' });
    expect(reasonRows(racks, 75)[0]).toMatchObject({ rack: null, racks: ['r601', 'r602'] });
    expect(reasonRows([...racks, lone, ...others], 75)[0]).toMatchObject({ racks: [] });
    expect(
      reasonRows(
        r05(() => 'Not responding'),
        75
      )[0]
    ).toMatchObject({ racks: ['r05'] });
  });

  it('gives each row a key of its own, in words', () => {
    const keys = reasonRows(
      [
        ...r05(() => 'Not responding'),
        node('c200', 'down', 'Not responding'),
        node('c201', 'drain', ''),
        node('c202', 'drain', 'Not responding'),
      ],
      75
    ).map((r) => r.key);
    expect(keys).toEqual([
      'Rack r05',
      'Down, Not responding',
      'Drained',
      'Drained, Not responding',
    ]);
  });
});
