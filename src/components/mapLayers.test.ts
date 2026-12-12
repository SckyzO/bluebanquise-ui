import { describe, expect, it } from 'vitest';
import type { Host, Snapshot } from '../data/model';
import { createSimulatorSource } from '../sim';
import { cellClass, cellState, hostRows, legend, stateLabel, type Layer } from './mapLayers';

// The seeded world: 488 hosts, c017 in maintenance under an unacknowledged error.
const snapshot = createSimulatorSource().getSnapshot();
const host = (name: string): Host => {
  const found = snapshot.hosts.find((h) => h.name === name);
  if (!found) throw new Error(`No host ${name} in the seeded world`);
  return found;
};
const LAYERS: Layer[] = ['fed', 'sup', 'power', 'slurm', 'alerts'];

describe('cellClass', () => {
  it('gives off and unknown different classes on the power layer', () => {
    const off = { ...host('c001'), power: 'off', packs: { operation: 'ok' } } satisfies Host;
    const unknown = { ...host('c001'), power: 'unknown', packs: {} } satisfies Host;
    expect(cellClass(off, 'power', snapshot)).not.toBe(cellClass(unknown, 'power', snapshot));
    expect(cellClass(off, 'power', snapshot)).toContain('inset-ring-2');
  });

  it('turns a power read gone stale into unknown, not off', () => {
    const stale = { ...host('c001'), power: 'off', packs: { operation: 'unknown' } } satisfies Host;
    expect(cellState(stale, 'power', snapshot)).toBe('unknown');
  });

  it('treats a host absent from the Operation pack as unknown, not on or off', () => {
    const absent = { ...host('c001'), power: 'on', packs: {} } satisfies Host;
    expect(cellState(absent, 'power', snapshot)).toBe('unknown');
    expect(cellClass(absent, 'power', snapshot)).toBe(
      cellClass({ ...absent, power: 'unknown' }, 'power', snapshot)
    );
    expect(stateLabel(absent, 'power', snapshot)).toBe('Unknown or old data');
  });

  it('marks a non-Slurm host as "none" on the Slurm layer', () => {
    const login = host('mg1');
    expect(login.slurm).toBeNull();
    expect(cellState(login, 'slurm', snapshot)).toBe('none');
    const node = snapshot.hosts.find((h) => h.slurm !== null);
    expect(node && cellState(node, 'slurm', snapshot)).toBe(node?.slurm);
  });

  it('turns a Slurm read gone stale into unknown, on the layer and in the tooltip', () => {
    const idle = { ...host('c001'), slurm: 'idle', packs: { slurm: 'unknown' } } satisfies Host;
    expect(cellState(idle, 'slurm', snapshot)).toBe('unknown');
    expect(stateLabel(idle, 'slurm', snapshot)).toBe('Unknown or old data');
    expect(hostRows(idle, snapshot)).toContainEqual({
      source: 'Slurm',
      text: 'Unknown or old data',
    });
    const fresh = { ...idle, packs: { slurm: 'ok' } } satisfies Host;
    expect(cellState(fresh, 'slurm', snapshot)).toBe('idle');
    expect(hostRows(fresh, snapshot)).toContainEqual({ source: 'Slurm', text: 'Idle' });
  });

  it('shows the hidden-error dot of c017 on the federated layer only', () => {
    const c017 = host('c017');
    expect(c017.hiddenError).toBe(true);
    expect(cellClass(c017, 'fed', snapshot)).toContain('after:bg-error-500');
    for (const layer of LAYERS.filter((l) => l !== 'fed')) {
      expect(cellClass(c017, layer, snapshot)).not.toContain('after:bg-error-500');
    }
    expect(cellClass(host('c001'), 'fed', snapshot)).not.toContain('after:bg-error-500');
  });

  it('hatches maintenance so that it never relies on color alone', () => {
    const maintenance = cellClass({ ...host('c001'), fed: 'maintenance' }, 'fed', snapshot);
    expect(maintenance).toContain('repeating-linear-gradient');
    expect(cellClass({ ...host('c001'), fed: 'ok' }, 'fed', snapshot)).not.toContain('repeating');
  });

  it('rates a host by its worst firing alert, and ignores the others', () => {
    const alerts: Snapshot['alerts'] = [
      {
        fp: '1',
        name: 'A',
        severity: 'warning',
        host: 'c001',
        summary: '',
        since: 0,
        state: 'firing',
      },
      {
        fp: '2',
        name: 'B',
        severity: 'critical',
        host: 'c001',
        summary: '',
        since: 0,
        state: 'firing',
      },
      {
        fp: '3',
        name: 'C',
        severity: 'critical',
        host: 'c002',
        summary: '',
        since: 0,
        state: 'silenced',
      },
      {
        fp: '4',
        name: 'D',
        severity: 'warning',
        host: 'c003',
        summary: '',
        since: 0,
        state: 'firing',
      },
    ];
    const s = { ...snapshot, alerts };
    expect(cellState(host('c001'), 'alerts', s)).toBe('error');
    expect(cellState(host('c002'), 'alerts', s)).toBe('none');
    expect(cellState(host('c003'), 'alerts', s)).toBe('warning');
  });
});

describe('legend', () => {
  it.each(LAYERS)('counts sum to 488 on the %s layer', (layer) => {
    const entries = legend(layer, snapshot);
    expect(entries.reduce((sum, e) => sum + e.count, 0)).toBe(488);
    expect(new Set(entries.map((e) => e.key)).size).toBe(entries.length);
  });

  it('counts the hosts it is given', () => {
    const compute = snapshot.hosts.filter((h) => h.group === 'fn_compute');
    const entries = legend('fed', snapshot, compute);
    expect(entries.reduce((sum, e) => sum + e.count, 0)).toBe(384);
  });
});

describe('hostRows', () => {
  const operation = (h: Host) => hostRows(h, snapshot).find((r) => r.source === 'Operation')?.text;

  it('says the same as the cell about Operation data gone stale or absent', () => {
    const base = host('c001');
    expect(operation({ ...base, power: 'off', packs: { operation: 'ok' } })).toBe('Off');
    expect(operation({ ...base, power: 'off', packs: { operation: 'unknown' } })).toBe(
      'Unknown or old data'
    );
    expect(operation({ ...base, power: 'on', packs: {} })).toBe('Unknown or old data');
  });

  it('gives one row per source, Slurm only for a node', () => {
    expect(hostRows(host('c017'), snapshot).map((r) => r.source)).toEqual([
      'Supervision',
      'Operation',
      'Slurm',
      'Alerts',
    ]);
    expect(hostRows(host('mg1'), snapshot).map((r) => r.source)).not.toContain('Slurm');
  });
});
