import { describe, expect, it } from 'vitest';
import type { Alert, ProbeResult } from '../../data/model';
import { attentionRows, attentionText, type AttentionRow } from './attention';
import { hostFixture, type FixtureName } from '../../data/fixtures/hosts';
import { isStale, productionOf, toHandle } from './production';

// The rows the Actions count includes: those with an item in the Actions menu (spec section 4).
const counted = (row: AttentionRow) =>
  row.kind === 'latched' ||
  row.kind === 'drained' ||
  row.kind === 'down' ||
  row.kind === 'maintenance';

const NAMES: FixtureName[] = [
  'c017',
  'c017-mockup',
  'c098',
  'g013',
  'c211',
  'c212',
  'io01',
  'c001',
  'stale-slurm',
  'never-probed',
  'never-operation',
  'never-slurm',
  'never-supervision',
];

describe('attentionRows', () => {
  it("lists the mockup's c017 as latched, drained, maintenance, then its alert", () => {
    const kinds = attentionRows(hostFixture('c017-mockup')).map((r) => r.kind);
    expect(kinds).toEqual(['latched', 'drained', 'maintenance', 'alert']);
  });

  it('reads who and when', () => {
    const input = hostFixture('c017-mockup');
    const drained = attentionRows(input).find((r) => r.kind === 'drained');
    expect(drained).toMatchObject({ by: 'mlefevre', reason: '[mlefevre] disk swap' });
    input.detail = { ...input.detail, host: { ...input.detail.host, slurmReasonAt: null } };
    expect(attentionRows(input).find((r) => r.kind === 'drained')).toMatchObject({ at: null });
  });

  it('dates a latched error by its newest Error event, and by nothing once the event left the feed', () => {
    const input = hostFixture('c017');
    const errors = input.events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
    expect(errors.length).toBeGreaterThan(0);
    const newest = Math.max(...errors.map((e) => e.ts));
    const first = attentionRows(input).find((r) => r.kind === 'latched');
    expect(first).toMatchObject({ at: newest });
    const gone = attentionRows({ ...input, events: [] }).find((r) => r.kind === 'latched');
    expect(gone).toMatchObject({ at: null });
  });

  it('says it passes now', () => {
    const input = hostFixture('c017');
    const probes = input.detail.supervision.probes.map((p) => ({ ...p, ok: true, output: '' }));
    input.detail = { ...input.detail, supervision: { ...input.detail.supervision, probes } };
    const row = attentionRows(input).find((r) => r.kind === 'latched');
    expect(row).toMatchObject({ checks: [], output: null });
  });

  it('keeps three alert rows, then one "more" row', () => {
    const input = hostFixture('c001');
    const alert = (i: number, severity: Alert['severity']): Alert => ({
      fp: `fp${i}`,
      name: `A${i}`,
      severity,
      host: 'c001',
      summary: 's',
      since: 1000 * i,
      state: 'firing',
      labels: { alertname: `A${i}` },
    });
    input.alerts = [
      alert(1, 'info'),
      alert(2, 'critical'),
      alert(3, 'warning'),
      alert(4, 'critical'),
      alert(5, 'warning'),
    ];
    const rows = attentionRows(input);
    expect(rows.map((r) => (r.kind === 'alert' ? r.alert.fp : r.kind))).toEqual([
      'fp4',
      'fp2',
      'fp5',
      'moreAlerts',
    ]);
    expect(rows.at(-1)).toEqual({ kind: 'moreAlerts', count: 2 });
  });

  it('shows the failing checks of a host in maintenance that is not latched', () => {
    const input = hostFixture('g013');
    const probes = [
      {
        id: 'ssh_check_dmesg_errors',
        label: 'Kernel errors',
        args: '',
        ok: false,
        notChecked: false,
        output: 'oops\nmore',
      },
    ];
    input.detail = { ...input.detail, supervision: { ...input.detail.supervision, probes } };
    expect(attentionRows(input).map((r) => r.kind)).toEqual(['failing', 'drained', 'maintenance']);
  });

  it('says nothing of old data for a host with no probe checked', () => {
    const input = hostFixture('c001');
    const { host, supervision } = input.detail;
    const packs = { ...host.packs, supervision: 'unknown' as const };
    const notChecked = ['check_prometheus@node_temperature'];
    const rowsOf = (noneChecked: boolean) =>
      attentionRows({
        ...input,
        detail: { ...input.detail, supervision, host: { ...host, packs, notChecked, noneChecked } },
      }).map((r) => r.kind);
    expect(rowsOf(true)).toEqual([]);
    expect(rowsOf(false)).toEqual(['stale']);
  });

  it('a stale Slurm replaces the Drained row', () => {
    const input = hostFixture('stale-slurm');
    const rows = attentionRows(input);
    expect(rows).toEqual([{ kind: 'stale', pack: 'slurm', since: input.sources.slurm.asOf }]);
  });

  it('a pack that never answered has a stale row with since null', () => {
    expect(attentionRows(hostFixture('never-probed'))).toEqual([
      { kind: 'stale', pack: 'supervision', since: 'neverProbed' },
    ]);
    const input = hostFixture('never-operation');
    expect(input.detail.host.packs).not.toHaveProperty('operation');
    expect(input.sources.operation.asOf).toBe(0);
    expect(attentionRows(input)).toEqual([{ kind: 'stale', pack: 'operation', since: null }]);
  });

  it('a Slurm that never answered is stale on every host', () => {
    const input = hostFixture('never-slurm');
    expect(input.sources.slurm.asOf).toBe(0);
    expect(isStale(input, 'slurm')).toBe(true);
    expect(isStale(input, 'operation')).toBe(false);
    expect(attentionRows(input)).toEqual([{ kind: 'stale', pack: 'slurm', since: null }]);
    expect(attentionRows(input).filter(counted)).toHaveLength(0);
  });

  it('isStale is false for a node of fresh packs, and for a non-Slurm host of a fresh Slurm', () => {
    expect(isStale(hostFixture('c098'), 'slurm')).toBe(false);
    expect(isStale(hostFixture('io01'), 'slurm')).toBe(false);
    expect(isStale(hostFixture('stale-slurm'), 'slurm')).toBe(true);
  });

  it('a Supervision that never answered gives its row, and the pill says unknown', () => {
    const input = hostFixture('never-supervision');
    expect(input.detail.host.packs.supervision).toBe('unknown');
    expect(input.sources.supervision.asOf).toBe(0);
    expect(attentionRows(input).map((r) => r.kind)).toEqual(['stale']);
    expect(productionOf(input)).toEqual({ state: 'unknown', pack: 'supervision' });
  });

  it('counts a maintenance only when the pack reports it, as the pill does', () => {
    const input = hostFixture('c001');
    input.detail = {
      ...input.detail,
      supervision: {
        ...input.detail.supervision,
        maintenance: { since: 1, by: 'jdoe', reason: 'x' },
      },
    };
    expect(attentionRows(input).filter(counted)).toHaveLength(toHandle(input));
  });

  it('counts the rows as toHandle does', () => {
    for (const name of NAMES) {
      const input = hostFixture(name);
      const n = attentionRows(input).filter(counted).length;
      expect(n, name).toBe(toHandle(input));
    }
  });
});

describe('attentionText', () => {
  const when = (t: number) => `at ${t}`;
  const dmesg: ProbeResult = {
    id: 'ssh_check_dmesg_errors',
    label: 'Kernel errors',
    args: '',
    ok: false,
    notChecked: false,
    output: 'x',
  };
  const alert: Alert = {
    fp: 'fp1',
    name: 'NodeDown',
    severity: 'critical',
    host: 'c017',
    summary: 's',
    since: 1,
    state: 'firing',
    labels: { alertname: 'NodeDown' },
  };

  it("says each row's title as one line of text, the absolute times kept and the relative ones left out", () => {
    // A reason outlives "15 min ago": it is the title of the row, less what only holds now.
    const texts = (
      [
        { kind: 'latched', checks: [dmesg], at: 5, output: 'x' },
        { kind: 'latched', checks: [dmesg], at: null, output: 'x' },
        { kind: 'latched', checks: [], at: 5, output: null },
        { kind: 'latched', checks: [], at: null, output: null },
        { kind: 'failing', checks: [dmesg, { ...dmesg, id: 'ipmi', label: 'BMC' }], output: 'x' },
        { kind: 'drained', by: 'mlefevre', reason: '[mlefevre] disk swap', at: 5 },
        { kind: 'drained', by: null, reason: '', at: null },
        { kind: 'down', reason: 'Not responding', at: 5 },
        { kind: 'down', reason: '', at: null },
        { kind: 'maintenance', since: 5, by: 'jdoe', reason: 'disk swap' },
        { kind: 'maintenance', since: null, by: 'jdoe', reason: 'disk swap' },
        { kind: 'maintenance', since: null, by: '', reason: '' },
        { kind: 'bmc' },
        { kind: 'alert', alert },
        { kind: 'stale', pack: 'slurm', since: 5 },
        { kind: 'stale', pack: 'supervision', since: 'neverProbed' },
        { kind: 'stale', pack: 'supervision', since: null },
        { kind: 'moreAlerts', count: 2 },
      ] satisfies AttentionRow[]
    ).map((row) => attentionText(row, when));
    expect(texts).toEqual([
      'Supervision: Kernel errors (dmesg) failed',
      'Supervision: Kernel errors (dmesg) failed, latched, not acknowledged',
      'Supervision: error latched',
      'Supervision: error latched, not acknowledged',
      'Supervision: Kernel errors (dmesg), BMC (ipmi) fails under maintenance',
      'Slurm: drained by mlefevre',
      'Slurm: drained',
      'Slurm: down since at 5',
      'Slurm: down',
      'Supervision: in maintenance since at 5 by jdoe',
      'Supervision: in maintenance by jdoe',
      'Supervision: in maintenance',
      'Operation: the BMC does not answer',
      'Alert NodeDown',
      'Slurm: no fresh data since at 5',
      'Supervision: never probed',
      'Supervision: no data yet',
      '2 more firing alerts',
    ]);
  });
});
