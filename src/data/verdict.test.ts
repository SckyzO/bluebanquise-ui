import { describe, expect, it } from 'vitest';
import { hostFixture, storeUnread, type WholeInput } from './fixtures/hosts';
import { durationText } from './age';
import type { Alert, Host, SlurmJob } from './model';
import { latchedAt, toHandle, type HostInput } from './production';
import { systemStates } from './systemStates';
import { verdictOf } from './verdict';

// It echoes the time it is given, so a test can tell which time reached the words.
const when = (t: number) => `T${t}`;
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
const withHost = (input: WholeInput, host: Partial<Host>): WholeInput =>
  withDetail(input, { host: { ...input.detail.host, ...host } });
const withDetail = (input: WholeInput, detail: Partial<WholeInput['detail']>): WholeInput => ({
  ...input,
  detail: { ...input.detail, ...detail },
});
const unclaimed = (input: WholeInput): WholeInput => ({
  ...input,
  detail: { ...input.detail, store: { ...input.detail.store, claim: null } },
});
const withAlerts = (input: WholeInput, state: Alert['state']): WholeInput => ({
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
    // The last pass the host page holds, not the page's clock.
    const lastPass = input.detail.supervision.lastProbe;
    expect(lastPass).not.toBeNull();
    expect(lastPass).not.toBe(input.now);
    expect(verdictOf(input, [], 'risk', when)).toEqual({
      state: 'unknown',
      text: 'State unknown',
      intent: 'neutral',
      why: `No fresh data from Supervision, last pass at T${lastPass}`,
    });
  });

  it('keeps what the lists say of a host whose own answers are missing', () => {
    const input = hostFixture('c017-mockup');
    const bare = (of: WholeInput): HostInput => {
      const unread = storeUnread(unclaimed(of));
      return { ...unread, detail: { ...unread.detail, supervision: null } };
    };
    expect(verdictOf(bare(input), [], 'risk', when)).toMatchObject({
      state: 'out',
      text: 'Out of production: 3 to fix',
      why: 'in maintenance; drained by mlefevre',
    });
    // Nothing says that someone is on it: a critical alert is then a risk.
    const alerts = input.alerts.map(
      (a) => ({ ...a, severity: 'critical', state: 'firing' }) as const
    );
    const drained = bare(withHost({ ...input, alerts }, { slurm: 'drain' }));
    expect(alerts.length).toBeGreaterThan(0);
    expect(verdictOf(drained, [], 'risk', when).intent).toBe('danger');
  });

  it('names what fails from the summary, before the details of the host', () => {
    const input = storeUnread(
      withHost(hostFixture('c330'), { failed: ['check_bmc'], latched: false })
    );
    const bare: HostInput = {
      ...input,
      events: [],
      detail: { ...input.detail, supervision: null },
    };
    expect(verdictOf(bare, null, 'risk', when).why).toBe(
      'BMC answers (bmc) failed; still takes jobs'
    );
  });

  it('says that no pack tells, on a site where none does', () => {
    const input = withHost(hostFixture('mg1'), { packs: { operation: 'ok' } });
    const failure = {
      kind: 'absent',
      message: 'Not here.',
      since: 1,
      count: 2,
      refusedLogin: false,
    } as const;
    const supervision = { ...input.sources.supervision, asOf: 0, failure };
    expect(
      verdictOf({ ...input, sources: { ...input.sources, supervision } }, null, 'risk', when)
    ).toEqual({
      state: 'unknown',
      text: 'State unknown',
      intent: 'neutral',
      why: 'No pack says whether it is in production',
    });
  });

  it('says nothing of the jobs while nothing has given them', () => {
    expect(verdictOf(hostFixture('c001'), null, 'risk', when)).toMatchObject({
      text: 'In production',
      why: '',
    });
  });

  it('N is toHandle, and the text drops it at 0', () => {
    for (const name of ['c017', 'c330'] as const) {
      const input = hostFixture(name);
      expect(verdictOf(input, [], 'risk', when).text).toBe(
        `Out of production: ${toHandle(input)} to fix`
      );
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
    const states = Object.values(systemStates(maint, [], when));
    const expected = states.some((s) => s.intent === 'danger') ? 'danger' : 'warning';
    expect(verdictOf(maint, [], 'worst', when).intent).toBe(expected);
    const calm: HostInput = {
      ...maint,
      alerts: [],
      detail: {
        ...maint.detail,
        host: { ...maint.detail.host, hiddenError: false, latched: false },
      },
    };
    expect(Object.values(systemStates(calm, [], when)).some((s) => s.intent === 'danger')).toBe(
      false
    );
    expect(verdictOf(calm, [], 'worst', when)).toMatchObject({ state: 'out', intent: 'warning' });
  });

  it('why: the Supervision cause, the Slurm cause, still takes jobs', () => {
    const c017 = hostFixture('c017');
    const failedAt = latchedAt(c017.events) ?? c017.detail.supervision.lastProbe!;
    expect(verdictOf(c017, [], 'risk', when).why).toBe(
      `Kernel errors (dmesg) failed ${durationText(failedAt, c017.now)} ago; drained by supervision`
    );
    const c330 = hostFixture('c330');
    const bmcAt = latchedAt(c330.events) ?? c330.detail.supervision.lastProbe!;
    expect(verdictOf(c330, [], 'risk', when).why).toBe(
      `BMC answers (bmc) failed ${durationText(bmcAt, c330.now)} ago; still takes jobs`
    );
    const maint = hostFixture('c017-mockup');
    const since = maint.detail.supervision.maintenance!.since!;
    expect(verdictOf(maint, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; drained by mlefevre`
    );
  });

  it('why: the words of a record that is missing, a drain nobody signed, a down', () => {
    const maint = hostFixture('c017-mockup');
    const since = maint.detail.supervision.maintenance!.since!;
    const noRecord = withDetail(maint, {
      supervision: { ...maint.detail.supervision, maintenance: null },
    });
    expect(verdictOf(noRecord, [], 'risk', when).why).toBe('in maintenance; drained by mlefevre');
    const anon = withHost(maint, { slurmReason: 'disk swap' });
    expect(verdictOf(anon, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; drained`
    );
    const draining = withHost(maint, { draining: true });
    expect(verdictOf(draining, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; draining, by mlefevre`
    );
    const anonDraining = withHost(anon, { draining: true });
    expect(verdictOf(anonDraining, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; draining`
    );
    const silent = withHost(maint, { notResponding: true });
    expect(verdictOf(silent, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; drained by mlefevre, not responding`
    );
    const resuming = withHost(maint, { slurm: 'resuming' });
    expect(verdictOf(resuming, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; resuming`
    );
    const down = withHost(maint, { slurm: 'down' });
    expect(verdictOf(down, [], 'risk', when).why).toBe(
      `in maintenance by mlefevre ${durationText(since, maint.now)} ago; down`
    );
  });

  it.each([
    [{ since: null, by: 'jdoe' }, 'in maintenance by jdoe'],
    [{ since: null, by: '' }, 'in maintenance'],
    [{ since: 0, by: '' }, 'in maintenance for 3 h'],
  ])('why: a maintenance of which Supervision does not say all, %o', (told, why) => {
    const maint = { ...hostFixture('c017-mockup'), now: 3 * 3_600_000 };
    const maintenance = { ...told, reason: '' };
    const input = withDetail(maint, {
      supervision: { ...maint.detail.supervision, maintenance },
    });
    expect(verdictOf(input, [], 'risk', when).why).toBe(`${why}; drained by mlefevre`);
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

  it('a running job with no name is named by its id', () => {
    const c001 = hostFixture('c001');
    expect(verdictOf(c001, [job(42, '', 'fpetit')], 'risk', when).why).toBe(
      'Running 1 job (42, fpetit)'
    );
  });

  it('stale Slurm: no Slurm cause, no still takes jobs, and risk does not read it', () => {
    const stale = (input: HostInput): HostInput => ({
      ...input,
      sources: { ...input.sources, slurm: { ...input.sources.slurm, asOf: 0 } },
    });
    // The Supervision cause is the same either way: Supervision's data stays fresh.
    const cause = (input: HostInput) => systemStates(input, [], when).supervision.reason;
    for (const slurm of ['drain', 'down', 'idle'] as const) {
      const fresh = withHost(hostFixture('c017'), {
        slurm,
        slurmReason: '[supervision] ssh_check_dmesg_errors',
      });
      const base = unclaimed({ ...fresh, alerts: [] });
      const old = verdictOf(stale(base), [], 'risk', when);
      expect(old).toMatchObject({ state: 'out', intent: 'warning', why: cause(base) });
      const live = verdictOf(base, [], 'risk', when);
      const tail = { drain: 'drained by supervision', down: 'down', idle: 'still takes jobs' }[
        slurm
      ];
      expect(live.why).toBe(`${cause(base)}; ${tail}`);
      expect(live.intent).toBe(slurm === 'idle' ? 'danger' : 'warning');
    }
  });
});
