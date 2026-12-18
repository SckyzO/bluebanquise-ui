import { describe, expect, it } from 'vitest';
import { formatWhen } from '../app/time';
import { hostFixture } from '../pages/host/fixtures/hosts';
import { durationText } from './age';
import type { Alert, Host } from './model';
import { dataAt, noFreshData, type HostInput } from './production';
import { systemStates } from './systemStates';

const whenOf = (input: HostInput) => (t: number) => formatWhen(t, input.now, 'UTC');
const states = (name: Parameters<typeof hostFixture>[0]) => {
  const input = hostFixture(name);
  return { input, when: whenOf(input), s: systemStates(input, whenOf(input)) };
};
const withHost = (input: HostInput, host: Partial<Host>): HostInput => ({
  ...input,
  detail: { ...input.detail, host: { ...input.detail.host, ...host } },
});
const alert = (
  name: string,
  state: Alert['state'],
  severity: Alert['severity'],
  since = 0
): Alert => ({
  fp: `${name}-${state}`,
  name,
  severity,
  host: 'c001',
  summary: name,
  since,
  state,
});

describe('durationText', () => {
  it('says minutes, hours, then days', () => {
    expect(durationText(0, 0)).toBe('0 min');
    expect(durationText(0, 59 * 60_000)).toBe('59 min');
    expect(durationText(0, 3 * 3_600_000)).toBe('3 h');
    expect(durationText(0, 49 * 3_600_000)).toBe('2 d');
  });
});

describe('systemStates', () => {
  it('c017: a failing probe, a drain, a critical alert', () => {
    const { s } = states('c017');
    expect(s.supervision).toMatchObject({ value: 'Error', intent: 'danger', detail: null });
    expect(s.supervision.reason).toMatch(/^Kernel errors \(dmesg\) failed \d+ h ago$/);
    expect(s.slurm).toMatchObject({ value: 'Drained', intent: 'warning' });
    expect(s.slurm.reason).toMatch(/^By supervision \d+ h ago: dmesg$/);
    expect(s.power).toMatchObject({ value: 'On', intent: 'success' });
    expect(s.alerts).toMatchObject({
      value: '1 firing',
      intent: 'danger',
      detail: '0 pending · 0 silenced',
    });
    expect(s.alerts.reason).toMatch(/^BlueBanquiseHostError, critical, for \d+ h$/);
  });

  it('c330: Slurm still takes jobs while the node is out, BMC down', () => {
    const { s } = states('c330');
    expect(s.slurm).toMatchObject({
      value: 'Idle',
      intent: 'warning',
      reason: 'Ready for jobs: it still takes jobs',
    });
    expect(s.power).toMatchObject({ value: 'BMC error', intent: 'danger' });
    expect(s.supervision.intent).toBe('danger');
  });

  it('c001: every tile is success', () => {
    const { s } = states('c001');
    for (const id of ['supervision', 'slurm', 'power', 'alerts'] as const) {
      expect(s[id].intent).toBe('success');
    }
    expect(s.supervision.reason).toMatch(/^Every probe passed \((\d+) of \1\)$/);
    expect(s.alerts).toMatchObject({
      value: 'None firing',
      reason: 'Nothing pending or silenced either',
      detail: null,
    });
  });

  it('svc4: a silenced alert', () => {
    expect(states('svc4').s.alerts).toMatchObject({
      value: '1 silenced',
      intent: 'neutral',
      reason: 'Silenced: NodeClockSkew',
    });
  });

  it('c288: a pending alert', () => {
    expect(states('c288').s.alerts).toMatchObject({
      value: '1 pending',
      intent: 'neutral',
      reason: 'Pending: NodeMemoryPressure',
    });
  });

  it('io01: not a Slurm node', () => {
    expect(states('io01').s.slurm).toMatchObject({
      value: 'None',
      intent: 'neutral',
      reason: 'Not a Slurm node',
    });
  });

  it('stale-slurm: Unknown with the no-fresh-data sentence', () => {
    const { input, when, s } = states('stale-slurm');
    expect(s.slurm).toMatchObject({
      value: 'Unknown',
      intent: 'neutral',
      reason: noFreshData('slurm', dataAt(input, 'slurm'), when),
      at: dataAt(input, 'slurm'),
    });
  });

  it('never-probed: the Supervision tile says Never probed', () => {
    const { s } = states('never-probed');
    expect(s.supervision.reason).toBe('Never probed');
  });

  it('never-supervision: Unknown with the no-fresh-data sentence, never a stale OK', () => {
    const { input, when, s } = states('never-supervision');
    expect(s.supervision).toMatchObject({
      value: 'Unknown',
      intent: 'neutral',
      reason: noFreshData('supervision', dataAt(input, 'supervision'), when),
    });
  });

  it('c211: maintenance, with the hidden error kept in detail', () => {
    const { input, s } = states('c211');
    expect(s.supervision).toMatchObject({ value: 'Maintenance', intent: 'warning' });
    expect(s.supervision.reason).toMatch(/^In maintenance since /);
    const hidden = systemStates(withHost(input, { hiddenError: true }), whenOf(input));
    expect(hidden.supervision.detail).toBe('Error under maintenance');
  });

  it('mixed alerts: firing beats silenced beats inhibited beats pending', () => {
    const input = hostFixture('c001');
    const mixed: HostInput = {
      ...input,
      alerts: [
        alert('P1', 'pending', 'warning'),
        alert('S1', 'silenced', 'warning'),
        alert('S2', 'silenced', 'warning'),
        alert('I1', 'inhibited', 'warning'),
        alert('F1', 'firing', 'warning', input.now - 3_600_000),
      ],
    };
    const when = whenOf(input);
    expect(systemStates(mixed, when).alerts).toMatchObject({
      value: '1 firing',
      intent: 'warning',
      detail: '1 pending · 2 silenced',
      reason: 'F1, warning, for 1 h',
    });
    const quiet = { ...mixed, alerts: mixed.alerts.filter((a) => a.state !== 'firing') };
    expect(systemStates(quiet, when).alerts).toMatchObject({
      value: '2 silenced',
      reason: 'Silenced: S1',
      detail: null,
    });
    const inhibited = {
      ...mixed,
      alerts: mixed.alerts.filter((a) => a.state === 'inhibited' || a.state === 'pending'),
    };
    expect(systemStates(inhibited, when).alerts).toMatchObject({
      value: '1 inhibited',
      reason: 'Inhibited: I1',
    });
  });
});
