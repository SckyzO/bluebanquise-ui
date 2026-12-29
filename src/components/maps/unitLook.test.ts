import { describe, expect, it } from 'vitest';
import { readsAt } from '../../data/fixtures/snapshot';
import type { Host, Snapshot } from '../../data/model';
import { makeAlert, makeHost, NOW, seededOps } from '../../pages/operations/fixtures/ops';
import type { Layer } from '../mapLayers';
import { stateOn, stateWords, unitLook, unitWords } from './unitLook';

const WHOLE = 75;
const snapshot: Snapshot = { ...seededOps().snapshot, reads: readsAt(NOW), alerts: [] };

/** `total` hosts, the first ones changed by each count of `changed` in turn. */
function rack(total: number, ...changed: [number, Partial<Host>][]): Host[] {
  const overs = changed.flatMap(([n, over]) => Array<Partial<Host>>(n).fill(over));
  return Array.from({ length: total }, (_, i) => makeHost(`c${i + 1}`, overs[i]));
}

const look = (hosts: Host[], layer: Layer, size = hosts.length, shot = snapshot) =>
  unitLook({ hosts, size }, layer, shot, WHOLE);

const error: Partial<Host> = { fed: 'error' };
const maintenance: Partial<Host> = { fed: 'maintenance' };
const drained: Partial<Host> = { slurm: 'drain' };
const down: Partial<Host> = { slurm: 'down' };
const silent: Partial<Host> = { slurm: 'drain', notResponding: true };
const inMaintenance: Partial<Host> = { packs: { supervision: 'maintenance', slurm: 'ok' } };

describe('unitLook', () => {
  it.each([
    ['76 in error', rack(100, [76, error]), 'fed', 'whole', 'error', 76],
    ['75 in error', rack(100, [75, error]), 'fed', 'some', null, 75],
    ['40 drained, 36 down', rack(100, [40, drained], [36, down]), 'slurm', 'whole', 'drain', 76],
    ['38 drained, 38 down', rack(100, [38, drained], [38, down]), 'slurm', 'whole', 'down', 76],
    ['76 in maintenance', rack(100, [76, maintenance]), 'fed', 'whole', 'maintenance', 0],
    ['60 in maintenance', rack(100, [60, maintenance]), 'fed', 'fine', null, 0],
    ['10 in error', rack(100, [10, error]), 'fed', 'some', null, 10],
    ['9 in error', rack(100, [9, error]), 'fed', 'fine', null, 9],
    ['1 of 10 in error', rack(10, [1, error]), 'fed', 'fine', null, 1],
    ['2 of 10 in error', rack(10, [2, error]), 'fed', 'some', null, 2],
    ['the only host in error', rack(1, [1, error]), 'fed', 'fine', null, 1],
    ['1 down, 31 silent', rack(32, [1, down], [31, silent]), 'slurm', 'whole', 'down', 32],
    [
      'the same in maintenance',
      rack(32, [1, { ...down, ...inMaintenance }], [31, { ...silent, ...inMaintenance }]),
      'slurm',
      'whole',
      'drain',
      32,
    ],
    ['80 resuming', rack(100, [80, { slurm: 'resuming' }]), 'slurm', 'whole', 'resuming', 0],
  ] as const)('draws %s', (_, hosts, layer, kind, state, out) => {
    expect(look(hosts, layer)).toMatchObject({ kind, state, out });
  });

  it('counts a share against every host of the rack, those it does not hold too', () => {
    expect(look(rack(2, [2, down]), 'slurm', 32)).toMatchObject({
      kind: 'fine',
      state: null,
      out: 2,
    });
  });

  it('counts as out what each layer calls out', () => {
    const supervision = (state: 'error' | 'maintenance'): Partial<Host> => ({
      packs: { supervision: state },
    });
    const power = (state: Host['power']): Partial<Host> => ({
      power: state,
      packs: { operation: 'ok' },
    });
    const alerts = [
      makeAlert({ name: 'NodeDown', host: 'c1', severity: 'critical' }),
      makeAlert({ name: 'DiskFull', host: 'c2', severity: 'warning' }),
    ];
    const sup = rack(20, [1, supervision('error')], [2, supervision('maintenance')]);
    expect(look(sup, 'sup').out).toBe(1);
    expect(look(rack(20, [2, power('off')], [1, power('bmc')]), 'power').out).toBe(3);
    expect(look(rack(20), 'alerts', 20, { ...snapshot, alerts }).out).toBe(2);
  });

  it('counts the hosts of each state, a silent one as down', () => {
    expect(look(rack(4, [1, down], [2, silent]), 'slurm').counts).toEqual({ down: 3, idle: 1 });
  });

  it.each(['sup', 'alerts'] as const)('waits while %s has never answered', (layer) => {
    const never = { ...snapshot, reads: readsAt(null) };
    expect(look(rack(4), layer, 4, never)).toEqual({
      kind: 'waiting',
      state: null,
      out: 0,
      counts: {},
    });
  });
});

describe('stateOn', () => {
  it('calls a node down where Slurm drains it and hears nothing from it, on Slurm alone', () => {
    const [heard, unheard] = rack(2, [1, drained], [1, silent]);
    expect(stateOn(heard!, 'slurm', snapshot)).toBe('drain');
    expect(stateOn(unheard!, 'slurm', snapshot)).toBe('down');
    expect(stateOn(unheard!, 'fed', snapshot)).toBe('ok');
  });
});

describe('unitWords', () => {
  const words = (hosts: Host[], layer: Layer, shot = snapshot) =>
    unitWords('r202', look(hosts, layer, hosts.length, shot), layer, hosts.length);

  it('names the tile, its nodes and what is not fine on it', () => {
    expect(words(rack(32, [32, error]), 'fed')).toBe('r202, 32 nodes, 32 error');
    // The tile shows the sum of the states out, which no count of a state gives.
    expect(words(rack(32, [3, drained], [29, down]), 'slurm')).toBe(
      'r202, 32 nodes, 32 out, 3 drained, 29 down'
    );
    expect(words(rack(32, [3, error], [2, { fed: 'maintenance' }]), 'fed')).toBe(
      'r202, 32 nodes, 3 error, 2 maintenance'
    );
    expect(words(rack(1, [1, { power: 'bmc' }]), 'power')).toBe('r202, 1 node, 1 BMC error');
    const alerts = [makeAlert({ name: 'NodeDown', host: 'c1', severity: 'critical' })];
    expect(words(rack(2), 'alerts', { ...snapshot, alerts })).toBe('r202, 2 nodes, 1 critical');
  });

  it.each([
    ['fed', 'all OK'],
    ['sup', 'all OK'],
    ['power', 'all on'],
    ['slurm', 'none out'],
    ['alerts', 'no alert'],
  ] as const)('says that all is well on %s: %s', (layer, said) => {
    expect(words(rack(32), layer)).toBe(`r202, 32 nodes, ${said}`);
  });

  it('says that nothing is known yet', () => {
    expect(words(rack(32), 'sup', { ...snapshot, reads: readsAt(null) })).toBe(
      'r202, 32 nodes, no data yet'
    );
  });
});

describe('stateWords', () => {
  it('gives each state to say apart, in legend order', () => {
    expect(stateWords({ counts: { maintenance: 2, error: 32, ok: 4 } }, 'fed')).toEqual([
      { state: 'error', text: '32 error' },
      { state: 'maintenance', text: '2 maintenance' },
    ]);
  });

  it('writes a long count with a space', () => {
    expect(stateWords({ counts: { drain: 1280 } }, 'slurm')).toEqual([
      { state: 'drain', text: '1\u00a0280 drained' },
    ]);
  });

  it('gives nothing when nothing is to say', () => {
    expect(stateWords({ counts: { ok: 32 } }, 'fed')).toEqual([]);
  });
});
