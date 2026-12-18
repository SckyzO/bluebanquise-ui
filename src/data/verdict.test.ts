import { describe, expect, it } from 'vitest';
import { hostFixture } from '../pages/host/fixtures/hosts';
import type { Alert, SlurmJob } from './model';
import { dataAt, noFreshData, toHandle, type HostInput } from './production';
import { systemStates } from './systemStates';
import { verdictOf } from './verdict';

const when = (_t: number) => 'T';
const job = (id: number, name: string, user: string): SlurmJob => ({
  id,
  name,
  user,
  account: 'acc',
  partition: 'cpu',
  nodes: 'c001',
  cpus: 4,
  start: id,
  submit: id,
  reason: '',
});
const unclaimed = (input: HostInput): HostInput => ({
  ...input,
  detail: { ...input.detail, store: { ...input.detail.store, claim: null } },
});
const withAlerts = (input: HostInput, state: Alert['state']): HostInput => ({
  ...input,
  alerts: input.alerts.map((a) => ({ ...a, state })),
});

describe('verdictOf', () => {
  it('says In production, Out of production: N to fix and State unknown', () => {
    const inProd = verdictOf(hostFixture('c001'), [], 'risk', when);
    expect(inProd).toMatchObject({ state: 'in', text: 'In production', intent: 'success' });
    expect(verdictOf(hostFixture('c017'), [], 'risk', when)).toMatchObject({
      state: 'out',
      text: 'Out of production: 2 to fix',
    });
    const input = hostFixture('never-supervision');
    expect(verdictOf(input, [], 'risk', when)).toEqual({
      state: 'unknown',
      text: 'State unknown',
      intent: 'neutral',
      why: noFreshData('supervision', dataAt(input, 'supervision'), when),
    });
  });

  it('N is toHandle, and the text drops it at 0', () => {
    for (const name of ['c017', 'c330'] as const) {
      const input = hostFixture(name);
      expect(verdictOf(input, [], 'risk', when).text).toContain(String(toHandle(input)));
    }
    const input = hostFixture('c017');
    // Supervision says error with nothing latched, and Slurm takes jobs: nothing is left to fix.
    const zero: HostInput = {
      ...input,
      detail: {
        ...input.detail,
        host: {
          ...input.detail.host,
          latched: false,
          slurm: 'idle',
          packs: { ...input.detail.host.packs, supervision: 'error' },
        },
      },
    };
    expect(toHandle(zero)).toBe(0);
    expect(verdictOf(zero, [], 'risk', when)).toMatchObject({
      state: 'out',
      text: 'Out of production',
    });
  });

  it('risk: red while the node takes jobs, or a firing critical alert has no claim', () => {
    expect(verdictOf(hostFixture('c330'), [], 'risk', when).intent).toBe('danger');
    const c017 = hostFixture('c017');
    expect(c017.detail.store.claim).not.toBeNull();
    expect(verdictOf(c017, [], 'risk', when).intent).toBe('warning');
    expect(verdictOf(unclaimed(c017), [], 'risk', when).intent).toBe('danger');
    expect(verdictOf(unclaimed(withAlerts(c017, 'silenced')), [], 'risk', when).intent).toBe(
      'warning'
    );
    expect(verdictOf(unclaimed(withAlerts(c017, 'pending')), [], 'risk', when).intent).toBe(
      'warning'
    );
  });

  it('amber: always warning', () => {
    expect(verdictOf(hostFixture('c330'), [], 'amber', when).intent).toBe('warning');
    expect(verdictOf(unclaimed(hostFixture('c017')), [], 'amber', when).intent).toBe('warning');
  });

  it('worst: danger when a system says danger, else warning', () => {
    const c017 = hostFixture('c017');
    expect(verdictOf(c017, [], 'worst', when).intent).toBe('danger');
    const maint = hostFixture('c017-mockup');
    const states = Object.values(systemStates(maint, when));
    const expected = states.some((s) => s.intent === 'danger') ? 'danger' : 'warning';
    expect(verdictOf(maint, [], 'worst', when).intent).toBe(expected);
    const calm: HostInput = {
      ...maint,
      alerts: [],
      detail: { ...maint.detail, host: { ...maint.detail.host, hiddenError: false, latched: false } },
    };
    expect(Object.values(systemStates(calm, when)).some((s) => s.intent === 'danger')).toBe(false);
    expect(verdictOf(calm, [], 'worst', when)).toMatchObject({ state: 'out', intent: 'warning' });
  });

  it('why: the Supervision cause, the Slurm cause, still takes jobs', () => {
    expect(verdictOf(hostFixture('c017'), [], 'risk', when).why).toMatch(
      /^Kernel errors \(dmesg\) failed \d+ h ago; drained by supervision$/
    );
    expect(verdictOf(hostFixture('c330'), [], 'risk', when).why).toMatch(
      /^BMC answers \(bmc\) failed \d+ h ago; still takes jobs$/
    );
    const maint = hostFixture('c017-mockup');
    expect(verdictOf(maint, [], 'risk', when).why).toMatch(
      /^in maintenance by mlefevre \d+ min ago; drained by mlefevre$/
    );
  });

  it('why, in production: the running jobs', () => {
    const c001 = hostFixture('c001');
    const jobs = [job(3, 'nemo_ocean', 'fpetit'), job(2, 'wrf', 'a'), job(1, 'vasp', 'b')];
    expect(verdictOf(c001, [], 'risk', when).why).toBe('No job running');
    expect(verdictOf(c001, jobs.slice(0, 1), 'risk', when).why).toBe(
      'Running 1 job (nemo_ocean, fpetit)'
    );
    expect(verdictOf(c001, jobs, 'risk', when).why).toBe(
      'Running 3 jobs (nemo_ocean, fpetit + 2 more)'
    );
  });

  it('stale Slurm: no Slurm cause, no still takes jobs, and risk does not read it', () => {
    const input = hostFixture('stale-slurm');
    // c098 is idle or so; make it a host Supervision holds out.
    const out: HostInput = {
      ...input,
      detail: {
        ...input.detail,
        host: {
          ...input.detail.host,
          latched: true,
          packs: { ...input.detail.host.packs, supervision: 'error' },
          slurm: 'idle',
        },
      },
    };
    const v = verdictOf(unclaimed({ ...out, alerts: [] }), [], 'risk', when);
    expect(v.state).toBe('out');
    expect(v.why).not.toMatch(/drained|still takes jobs|down/);
    expect(v.intent).toBe('warning');
  });
});
