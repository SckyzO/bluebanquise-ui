import { describe, expect, it } from 'vitest';
import type { Alert, Host, Snapshot } from '../data/model';
import { createSimulatorSource } from '../sim';
import {
  cellState,
  hostLook,
  hostRows,
  LAYER_MARKERS,
  LAYER_STATES,
  legend,
  mapGroups,
  STATE_STATUS,
  type Layer,
} from './mapLayers';
import { presetLook } from './nodeMapStyle';

// The seeded world: 488 hosts, c017 in maintenance under an unacknowledged error.
const snapshot = createSimulatorSource().getSnapshot();
const host = (name: string): Host => {
  const found = snapshot.hosts.find((h) => h.name === name);
  if (!found) throw new Error(`No host ${name} in the seeded world`);
  return found;
};
const LAYERS: Layer[] = ['fed', 'sup', 'power', 'slurm', 'alerts'];
const stateOf = (layer: Layer, id: string | undefined) =>
  LAYER_STATES[layer].find((s) => s.id === id);

/** What the tooltip reads, row by row. */
const said = (h: Host, s: Snapshot) =>
  hostRows(h, s).map(({ source, words }) => ({
    source,
    text: words.map((w) => w.text).join(', '),
  }));

describe('LAYER_STATES', () => {
  // [label, status]: the looks are the style's (nodeMapStyle.test.ts).
  const declared = (layer: Layer) => LAYER_STATES[layer].map((s) => [s.label, STATE_STATUS[s.id]]);

  it('declares the states of each layer, in legend order, with their status', () => {
    const fed = [
      ['OK', 'OK'],
      ['Error', 'CRIT'],
      ['Maintenance', 'INFO'],
      ['Unknown or old data', 'UNKNOWN'],
    ];
    expect(declared('fed')).toEqual(fed);
    expect(declared('sup')).toEqual([...fed.slice(0, 3), ['Never probed', 'UNKNOWN']]);
    expect(declared('power')).toEqual([
      ['On', 'OK'],
      ['Off', 'INFO'],
      ['BMC error', 'CRIT'],
      ['Unknown or old data', 'UNKNOWN'],
    ]);
    expect(declared('slurm')).toEqual([
      ['Idle', 'OK'],
      ['Mixed', 'OK'],
      ['Allocated', 'OK'],
      ['Resuming', 'INFO'],
      ['Drained', 'WARN'],
      ['Down', 'CRIT'],
      ['Unknown or old data', 'UNKNOWN'],
      ['Not a Slurm node', 'OK'],
    ]);
    expect(declared('alerts')).toEqual([
      ['Critical', 'CRIT'],
      ['Warning', 'WARN'],
      ['No alert', 'OK'],
    ]);
  });

  it('counts as OK the states nobody has to look at, and only those', () => {
    const quiet = Object.entries(STATE_STATUS).filter(([, status]) => status === 'OK');
    expect(new Set(quiet.map(([key]) => key))).toEqual(
      new Set(['ok', 'idle', 'mix', 'alloc', 'none'])
    );
  });

  it('declares the error-under-maintenance dot on the federated layer only', () => {
    expect(LAYER_MARKERS.fed).toEqual([
      { id: 'hidden-error', label: 'Error under maintenance', intent: 'danger' },
    ]);
    for (const layer of LAYERS.filter((l) => l !== 'fed')) expect(LAYER_MARKERS[layer]).toEqual([]);
  });
});

describe('cellState and hostLook', () => {
  it('draws off and unknown apart on the power layer, off as a hollow mark', () => {
    const off = { ...host('c001'), power: 'off', packs: { operation: 'ok' } } satisfies Host;
    const unknown = { ...host('c001'), power: 'unknown', packs: {} } satisfies Host;
    expect(hostLook(off, 'power', snapshot)).toEqual({ state: 'off', status: 'INFO' });
    expect(hostLook(unknown, 'power', snapshot)).toEqual({ state: 'unknown', status: 'UNKNOWN' });
    expect(presetLook('bluebanquise', 'power', 'off').fill).toBe('hollow');
  });

  it('turns a power read gone stale into unknown, not off', () => {
    const stale = { ...host('c001'), power: 'off', packs: { operation: 'unknown' } } satisfies Host;
    expect(cellState(stale, 'power', snapshot)).toBe('unknown');
  });

  it('treats a host absent from the Operation pack as unknown, not on or off', () => {
    const absent = { ...host('c001'), power: 'on', packs: {} } satisfies Host;
    expect(cellState(absent, 'power', snapshot)).toBe('unknown');
    expect(hostLook(absent, 'power', snapshot)).toEqual(
      hostLook({ ...absent, power: 'unknown' }, 'power', snapshot)
    );
    expect(stateOf('power', hostLook(absent, 'power', snapshot).state)?.label).toBe(
      'Unknown or old data'
    );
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
    expect(stateOf('slurm', hostLook(idle, 'slurm', snapshot).state)?.label).toBe(
      'Unknown or old data'
    );
    expect(said(idle, snapshot)).toContainEqual({
      source: 'Slurm',
      text: 'Unknown or old data',
    });
    const fresh = { ...idle, packs: { slurm: 'ok' } } satisfies Host;
    expect(cellState(fresh, 'slurm', snapshot)).toBe('idle');
    expect(said(fresh, snapshot)).toContainEqual({ source: 'Slurm', text: 'Idle' });
  });

  it('shows the hidden-error dot of c017 on the federated layer only', () => {
    const c017 = host('c017');
    expect(c017.hiddenError).toBe(true);
    expect(hostLook(c017, 'fed', snapshot)).toEqual({
      state: 'maintenance',
      status: 'INFO',
      marker: 'hidden-error',
    });
    for (const layer of LAYERS.filter((l) => l !== 'fed')) {
      expect(hostLook(c017, layer, snapshot).marker).toBeUndefined();
    }
    expect(hostLook(host('c001'), 'fed', snapshot).marker).toBeUndefined();
  });

  it('hatches maintenance so that it never relies on color alone', () => {
    const maintenance = hostLook({ ...host('c001'), fed: 'maintenance' }, 'fed', snapshot);
    expect(presetLook('bluebanquise', 'fed', maintenance.state).fill).toBe('hatched');
    const ok = hostLook({ ...host('c001'), fed: 'ok' }, 'fed', snapshot);
    expect(presetLook('bluebanquise', 'fed', ok.state).fill).toBe('solid');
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
        labels: { alertname: 'A' },
      },
      {
        fp: '2',
        name: 'B',
        severity: 'critical',
        host: 'c001',
        summary: '',
        since: 0,
        state: 'firing',
        labels: { alertname: 'B' },
      },
      {
        fp: '3',
        name: 'C',
        severity: 'critical',
        host: 'c002',
        summary: '',
        since: 0,
        state: 'silenced',
        labels: { alertname: 'C' },
      },
      {
        fp: '4',
        name: 'D',
        severity: 'warning',
        host: 'c003',
        summary: '',
        since: 0,
        state: 'firing',
        labels: { alertname: 'D' },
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

describe('mapGroups', () => {
  it('puts the groups of more than 32 hosts first, across the whole width, then sorts by name', () => {
    expect(mapGroups(snapshot).map((g) => [g.id, g.hosts.length, g.wide])).toEqual([
      ['fn_compute', 384, true],
      ['fn_gpu', 64, true],
      ['fn_login', 4, false],
      ['fn_management', 2, false],
      ['fn_service', 8, false],
      ['fn_storage', 26, false],
    ]);
  });

  it('sorts them whatever the order of the hosts, a number in a name as a number', () => {
    const names = ['row10', 'row2', 'big_b', 'big_a'];
    const hosts = names.flatMap((group) =>
      snapshot.hosts.slice(0, group.startsWith('big') ? 33 : 1).map((h) => ({ ...h, group }))
    );
    expect(mapGroups({ ...snapshot, hosts }).map((g) => g.id)).toEqual([
      'big_a',
      'big_b',
      'row2',
      'row10',
    ]);
  });

  it('lets a group of 32 hosts share its line, and makes one of 33 wide', () => {
    const hosts = snapshot.hosts.slice(0, 65).map((h, i) => ({ ...h, group: i < 32 ? 'a' : 'b' }));
    expect(mapGroups({ ...snapshot, hosts }).map((g) => [g.id, g.wide])).toEqual([
      ['b', true],
      ['a', false],
    ]);
  });

  it('draws only the groups it is given, in the same order, and skips one the cluster lacks', () => {
    const groups = mapGroups(snapshot, ['fn_login', 'fn_nope', 'fn_gpu']);
    expect(groups.map((g) => [g.id, g.wide])).toEqual([
      ['fn_gpu', true],
      ['fn_login', false],
    ]);
  });
});

describe('hostRows', () => {
  const operation = (h: Host) => said(h, snapshot).find((r) => r.source === 'Operation')?.text;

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

  it('says beside Drained that a node no longer responds, on the map as on the others', () => {
    // Drained, then powered off for a repair.
    const c212 = host('c212');
    expect(cellState(c212, 'slurm', snapshot)).toBe('drain');
    expect(said(c212, snapshot)).toContainEqual({
      source: 'Slurm',
      text: 'Drained, not responding',
    });
    expect(said(host('c211'), snapshot)).toContainEqual({ source: 'Slurm', text: 'Drained' });
  });

  it('gives each answer the state the map draws for its source', () => {
    const c001 = {
      ...host('c001'),
      power: 'off',
      slurm: 'down',
      packs: { supervision: 'error', operation: 'ok', slurm: 'error' },
    } as const;
    expect(hostRows(c001, snapshot).map((r) => [r.source, r.layer, r.state])).toEqual([
      ['Supervision', 'sup', 'error'],
      ['Operation', 'power', 'off'],
      ['Slurm', 'slurm', 'down'],
      ['Alerts', 'alerts', 'none'],
    ]);
  });

  it('keeps an error to acknowledge an error, under a maintenance', () => {
    const c017 = { ...host('c017'), packs: { supervision: 'maintenance' }, latched: true } as const;
    expect(hostRows(c017, snapshot)[0]).toEqual({
      source: 'Supervision',
      layer: 'sup',
      state: 'maintenance',
      words: [
        { text: 'Maintenance', state: 'maintenance' },
        { text: 'error not acknowledged', state: 'error' },
      ],
    });
  });

  it('gives each alert its own severity, and the row the worst', () => {
    const alert = (name: string, severity: Alert['severity']): Alert => ({
      fp: name,
      name,
      severity,
      host: 'c001',
      summary: '',
      since: 0,
      state: 'firing',
      labels: { alertname: name },
    });
    const alerts = [alert('A', 'warning'), alert('B', 'critical'), alert('C', 'info')];
    expect(hostRows(host('c001'), { ...snapshot, alerts }).at(-1)).toEqual({
      source: 'Alerts',
      layer: 'alerts',
      state: 'error',
      words: [
        { text: 'A', state: 'warning' },
        { text: 'B', state: 'error' },
        { text: 'C', state: 'none' },
      ],
    });
  });
});

describe('a pack that does not answer', () => {
  it('has what it said last given as that in the tooltip', () => {
    const failure = { kind: 'down', message: '', since: 0, count: 2, refusedLogin: false } as const;
    const { slurmSummary, operationSummary } = snapshot.reads;
    const reads = {
      ...snapshot.reads,
      slurmSummary: { ...slurmSummary, failure },
      operationSummary: { ...operationSummary, failure },
    };
    const c001 = {
      ...host('c001'),
      power: 'on',
      slurm: 'drain',
      packs: { operation: 'ok', slurm: 'maintenance' },
    } as const;
    const rows = said(c001, { ...snapshot, reads });
    expect(rows).toContainEqual({ source: 'Operation', text: 'On, last known' });
    expect(rows).toContainEqual({ source: 'Slurm', text: 'Drained, last known' });
    // Neither healthy nor drained for sure: an answer that is missing.
    const states = hostRows(c001, { ...snapshot, reads }).map((r) => [r.source, r.state]);
    expect(states).toContainEqual(['Operation', 'unknown']);
    expect(states).toContainEqual(['Slurm', 'unknown']);
  });
});

describe('a site without every pack, before every answer', () => {
  const never = { asOf: null, failure: null };
  const absent = {
    ...snapshot.sources.operation,
    asOf: 0,
    failure: { kind: 'absent', message: '', since: 0, count: 1, refusedLogin: false },
  } as const;

  it('leaves the pack that is not installed out of the tooltip', () => {
    const without = { ...snapshot, sources: { ...snapshot.sources, operation: absent } };
    expect(hostRows(host('c001'), without).map((r) => r.source)).toEqual([
      'Supervision',
      'Slurm',
      'Alerts',
    ]);
  });

  it.each(['Supervision', 'Operation', 'Slurm'])(
    'says no data for %s while it has never answered',
    (source) => {
      const reads = {
        ...snapshot.reads,
        supervisionSummary: never,
        operationSummary: never,
        slurmSummary: never,
      };
      const c001 = { ...host('c001'), packs: { supervision: 'unknown' }, slurm: null } as const;
      expect(said(c001, { ...snapshot, reads })).toContainEqual({
        source,
        text: 'No data yet',
      });
      const row = hostRows(c001, { ...snapshot, reads }).find((r) => r.source === source);
      expect(row?.state).toBe('unknown');
    }
  );

  it('says no data for the alerts, not "None", while Alertmanager has never answered', () => {
    const waiting = { ...snapshot, reads: { ...snapshot.reads, alerts: never }, alerts: [] };
    expect(said(host('c001'), waiting)).toContainEqual({
      source: 'Alerts',
      text: 'No data yet',
    });
    expect(hostRows(host('c001'), waiting).at(-1)?.state).toBe('unknown');
  });
});
