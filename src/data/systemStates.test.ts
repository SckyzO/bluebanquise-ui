import { describe, expect, it } from 'vitest';
import { formatWhen } from '../app/time';
import { hostFixture, type WholeInput } from './fixtures/hosts';
import { readsAt } from './fixtures/snapshot';
import { durationText } from './age';
import type { Alert, Host, ProbeResult, SlurmJob } from './model';
import { dataAt, noFreshData, type HostInput } from './production';
import { systemStates } from './systemStates';

const whenOf = (input: HostInput) => (t: number) => formatWhen(t, input.now, 'UTC');
const states = (name: Parameters<typeof hostFixture>[0]) => {
  const input = hostFixture(name);
  return { input, when: whenOf(input), s: systemStates(input, [], whenOf(input)) };
};
const withHost = (input: WholeInput, host: Partial<Host>): WholeInput => ({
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
  labels: { alertname: name },
});

const job = (id: number): SlurmJob => ({
  id,
  name: 'llm_train',
  user: 'fpetit',
  account: 'acc',
  partition: 'gpu',
  nodes: 'c001',
  cpus: 4,
  start: id,
  submit: id,
  reason: '',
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
    expect(s.slurm.reason).toMatch(/^By supervision \d+ h ago: ssh_check_dmesg_errors$/);
    expect(s.power).toMatchObject({ value: 'On', intent: 'success' });
    expect(s.alerts).toMatchObject({
      value: '1 firing',
      intent: 'danger',
      detail: '0 pending · 0 silenced',
    });
    expect(s.alerts.reason).toMatch(/^BlueBanquiseHostError, critical, for \d+ h$/);
  });

  it('mark: the node map layer state each tile draws', () => {
    const marks = (name: Parameters<typeof hostFixture>[0]) => {
      const { s } = states(name);
      return [s.supervision.mark, s.slurm.mark, s.power.mark, s.alerts.mark];
    };
    expect(marks('c017')).toEqual(['error', 'drain', 'ok', 'error']);
    expect(marks('c330')).toEqual(['error', 'alloc', 'error', 'error']);
    expect(marks('c001')).toEqual(['ok', 'idle', 'ok', 'none']);
    expect(states('svc4').s.alerts.mark).toBe('none');
    expect(states('io01').s.slurm.mark).toBe('none');
    expect(states('stale-slurm').s.slurm.mark).toBe('unknown');
    expect(states('never-operation').s.power.mark).toBe('unknown');
  });

  it('c330: Slurm still takes jobs while the node is out, BMC down', () => {
    const { s } = states('c330');
    expect(s.slurm).toMatchObject({
      value: 'Allocated',
      intent: 'warning',
      reason: 'Not drained: new jobs can still start',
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

  it('mg1: a pending alert', () => {
    expect(states('mg1').s.alerts).toMatchObject({
      value: '1 pending',
      intent: 'neutral',
      reason: 'Pending: HostOutOfMemory',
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
    expect(s.supervision).toMatchObject({
      value: 'Unknown',
      intent: 'neutral',
      reason: 'Never probed',
    });
  });

  it('never-slurm: Unknown, not None, with the no-data sentence', () => {
    const { input, when, s } = states('never-slurm');
    expect(s.slurm).toMatchObject({
      value: 'Unknown',
      intent: 'neutral',
      reason: noFreshData('slurm', dataAt(input, 'slurm'), when),
    });
    expect(s.slurm.reason).toBe('No data yet from Slurm');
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
    const hidden = systemStates(withHost(input, { hiddenError: true }), [], whenOf(input));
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
    expect(systemStates(mixed, [], when).alerts).toMatchObject({
      value: '1 firing',
      intent: 'warning',
      detail: '1 pending · 2 silenced',
      reason: 'F1, warning, for 1 h',
    });
    const quiet = { ...mixed, alerts: mixed.alerts.filter((a) => a.state !== 'firing') };
    expect(systemStates(quiet, [], when).alerts).toMatchObject({
      value: '2 silenced',
      reason: 'Silenced: S1 and 1 more',
      detail: null,
    });
    const inhibited = {
      ...mixed,
      alerts: mixed.alerts.filter((a) => a.state === 'inhibited' || a.state === 'pending'),
    };
    expect(systemStates(inhibited, [], when).alerts).toMatchObject({
      value: '1 inhibited',
      reason: 'Inhibited: I1',
    });
  });

  it.each([
    ['firing', 'Worst, critical, for 1 h, and 2 more', 'Alone, info, for 1 h'],
    ['silenced', 'Silenced: Worst and 2 more', 'Silenced: Alone'],
    ['inhibited', 'Inhibited: Worst and 2 more', 'Inhibited: Alone'],
    ['pending', 'Pending: Worst and 2 more', 'Pending: Alone'],
  ] as const)(
    'names the most severe of the %s alerts, and counts the others',
    (state, many, one) => {
      const input = hostFixture('c001');
      const since = input.now - 3_600_000;
      const reasonOf = (alerts: Alert[]) =>
        systemStates({ ...input, alerts }, [], whenOf(input)).alerts.reason;
      const others = [
        alert('Hint', state, 'info', since),
        alert('Warm', state, 'warning', since),
        alert('Worst', state, 'critical', since),
      ];
      expect(reasonOf(others)).toBe(many);
      expect(reasonOf([alert('Alone', state, 'info', since)])).toBe(one);
    }
  );

  describe('hand-built inputs', () => {
    const base = () => hostFixture('c001');
    const withSup = (
      input: WholeInput,
      sup: Partial<WholeInput['detail']['supervision']>
    ): HostInput => ({
      ...input,
      detail: { ...input.detail, supervision: { ...input.detail.supervision, ...sup } },
    });
    const run = (input: HostInput, running: SlurmJob[] | null = []) =>
      systemStates(input, running, whenOf(input));

    const unread = (input: WholeInput): HostInput => ({
      ...input,
      events: [],
      detail: { ...input.detail, supervision: null },
    });

    it('says that the details of a host that is OK have not come', () => {
      expect(run(unread(base())).supervision).toMatchObject({
        value: 'OK',
        intent: 'success',
        reason: 'No details yet from Supervision',
        at: null,
      });
    });

    it('names the failed checks of the summary while the details have not come', () => {
      const error = (failed: string[], latched = false) =>
        run(
          unread(
            withHost(base(), {
              failed,
              latched,
              packs: { ...base().detail.host.packs, supervision: 'error' },
            })
          )
        ).supervision;
      expect(error(['ssh_check_dmesg_errors'])).toMatchObject({
        value: 'Error',
        intent: 'danger',
        reason: 'Kernel errors (dmesg) failed',
        at: null,
      });
      expect(error(['check_bmc', 'ssh', 'drift']).reason).toBe(
        'BMC answers (bmc) failed and 2 more'
      );
      expect(error([], true).reason).toBe('Error latched');
    });

    it('names them too when the last pass read is from before they failed', () => {
      const input = withHost(base(), {
        failed: ['check_bmc'],
        packs: { ...base().detail.host.packs, supervision: 'error' },
      });
      expect(run({ ...input, events: [] }).supervision.reason).toBe('BMC answers (bmc) failed');
    });

    it('says None for a pack that the site does not have', () => {
      const input = withHost(base(), { packs: {}, slurm: null, power: 'unknown' });
      const failure = {
        kind: 'absent',
        message: 'Not here.',
        since: 1,
        count: 2,
        refusedLogin: false,
      } as const;
      const gone = { ...input.sources.slurm, asOf: 0, failure };
      const sources = { ...input.sources, supervision: gone, operation: gone, slurm: gone };
      const none = {
        intent: 'neutral',
        value: 'None',
        reason: 'Not installed on this site',
        detail: null,
        at: null,
        mark: null,
      };
      expect(run({ ...input, sources })).toMatchObject({
        supervision: none,
        slurm: none,
        power: none,
        alerts: { value: 'None firing' },
      });
    });

    it('a host Supervision does not list is Unknown, not OK', () => {
      const input = base();
      const packs = { ...input.detail.host.packs };
      delete packs.supervision;
      const out = run({
        ...input,
        detail: { ...input.detail, host: { ...input.detail.host, packs } },
      });
      expect(out.supervision).toMatchObject({
        value: 'Unknown',
        intent: 'neutral',
        mark: 'unknown',
      });
    });

    it('maintenance with no record says In maintenance', () => {
      const input = withSup(
        withHost(base(), { packs: { ...base().detail.host.packs, supervision: 'maintenance' } }),
        { maintenance: null }
      );
      expect(run(input).supervision).toMatchObject({
        value: 'Maintenance',
        intent: 'warning',
        reason: 'In maintenance',
      });
    });

    it.each([
      [{ since: null, by: 'jdoe', reason: 'why' }, 'In maintenance by jdoe: why'],
      [{ since: 0, by: '', reason: 'why' }, 'In maintenance since 1 Jan 1970: why'],
      [{ since: null, by: 'jdoe', reason: '' }, 'In maintenance by jdoe'],
      [{ since: null, by: '', reason: '' }, 'In maintenance'],
    ])('a maintenance says no more than its record: %o', (maintenance, reason) => {
      const packs = { ...base().detail.host.packs, supervision: 'maintenance' as const };
      const input = withSup(withHost(base(), { packs }), { maintenance });
      expect(systemStates(input, [], () => '1 Jan 1970').supervision.reason).toBe(reason);
    });

    it('some probe not run yet: the reason counts the passed ones honestly', () => {
      const input = base();
      const [first, second, ...rest] = input.detail.supervision.probes;
      const probes = [first!, { ...second!, ok: null }, ...rest];
      const out = run(withSup(input, { probes }));
      expect(out.supervision).toMatchObject({
        value: 'OK',
        reason: `${probes.length - 1} of ${probes.length} passed`,
      });
      const all = run(withSup(input, { probes: probes.map((p) => ({ ...p, ok: true })) }));
      expect(all.supervision.reason).toBe(
        `Every probe passed (${probes.length} of ${probes.length})`
      );
    });

    describe('with probes that were not checked', () => {
      const skip = { ok: null, notChecked: true, output: 'Prometheus did not answer' };
      const total = base().detail.supervision.probes.length;
      const { packs } = base().detail.host;
      const said = (changes: Partial<ProbeResult>[], host: Partial<Host> = {}) => {
        const input = withHost(base(), host);
        const { probes } = input.detail.supervision;
        return run(withSup(input, { probes: probes.map((p, i) => ({ ...p, ...changes[i] })) }))
          .supervision;
      };

      it('stays green, and counts them apart', () => {
        expect(said([skip])).toMatchObject({
          value: 'OK',
          intent: 'success',
          reason: `${total - 1} of ${total} passed, 1 not checked`,
        });
      });

      it('counts one that never ran in neither', () => {
        expect(said([skip, { ok: null }]).reason).toBe(
          `${total - 2} of ${total} passed, 1 not checked`
        );
      });

      it('says of a host in error what failed, and no more', () => {
        const failed = { ok: false, output: 'oops' };
        const error = { packs: { ...packs, supervision: 'error' as const } };
        expect(said([failed], error).reason).toMatch(/ failed .* ago$/);
        expect(said([failed, skip], error).reason).toBe(said([failed], error).reason);
      });

      it('says that none was, on fresh data that gives nothing else', () => {
        const none = (notChecked: string[], noneChecked = true) =>
          said(
            Array.from({ length: total }, () => skip),
            { packs: { ...packs, supervision: 'unknown' }, notChecked, noneChecked }
          );
        const TEMPERATURE = 'check_prometheus@node_temperature';
        expect(none([TEMPERATURE])).toMatchObject({
          value: 'Unknown',
          intent: 'neutral',
          mark: 'unknown',
          reason: 'Node temperature was not checked',
        });
        expect(none([TEMPERATURE, 'check_bmc']).reason).toBe('2 probes were not checked');
        // Its data is old, whatever the list still says.
        expect(none([TEMPERATURE], false).reason).toMatch(/^No fresh data from Supervision/);
      });
    });

    it('slurm drain and down with an empty reason leave no trailing colon', () => {
      const input = base();
      const drain = run(
        withHost(input, { slurm: 'drain', slurmReason: '', slurmReasonAt: input.now - 7_200_000 })
      );
      expect(drain.slurm.reason).toBe('Drained 2 h ago');
      const at = input.now - 3_600_000;
      const down = run(withHost(input, { slurm: 'down', slurmReason: '', slurmReasonAt: at }));
      expect(down.slurm.reason).toBe(`Down since ${whenOf(input)(at)}`);
    });

    it('alerts: at equal severity the newest alert is the worst', () => {
      const input = base();
      const out = run({
        ...input,
        alerts: [
          alert('Older', 'firing', 'critical', input.now - 3_600_000),
          alert('Newer', 'firing', 'critical', input.now - 60_000),
        ],
      });
      expect(out.alerts.reason).toBe('Newer, critical, for 1 min, and 1 more');
    });

    it('ok but never probed', () => {
      const input = withSup(base(), { lastProbe: null });
      expect(run(input).supervision).toMatchObject({
        value: 'OK',
        intent: 'success',
        reason: 'Never probed',
      });
    });

    it('error with several failing probes adds "and N more"', () => {
      const input = base();
      const probes = input.detail.supervision.probes.map((p, i) => ({
        ...p,
        ok: i < 3 ? false : p.ok,
      }));
      const out = run(
        withSup(
          withHost(input, {
            latched: false,
            packs: { ...input.detail.host.packs, supervision: 'error' },
          }),
          { probes }
        )
      );
      expect(out.supervision.value).toBe('Error');
      expect(out.supervision.reason).toMatch(/^.+ \(.+\) failed \d+ (min|h|d) ago and 2 more$/);
    });

    it('latched with no failing probe', () => {
      const input = base();
      const out = run(withHost(input, { latched: true }));
      expect(out.supervision).toMatchObject({ value: 'Error', intent: 'danger' });
      expect(out.supervision.reason).toMatch(/^Error latched( \d+ (min|h|d) ago)?$/);
    });

    it('slurm down: since the time, the reason, danger', () => {
      const input = base();
      const at = input.now - 3_600_000;
      const down = withHost(input, {
        slurm: 'down',
        slurmReason: 'Not responding',
        slurmReasonAt: at,
      });
      expect(run(down).slurm).toMatchObject({
        value: 'Down',
        intent: 'danger',
        reason: `Down since ${whenOf(input)(at)}: Not responding`,
      });
      const noTime = withHost(input, {
        slurm: 'down',
        slurmReason: 'Not responding',
        slurmReasonAt: null,
      });
      expect(run(noTime).slurm.reason).toBe('Down: Not responding');
    });

    it('slurm drain with no author', () => {
      const input = base();
      const out = run(
        withHost(input, {
          slurm: 'drain',
          slurmReason: 'disk',
          slurmReasonAt: input.now - 2 * 3_600_000,
        })
      );
      expect(out.slurm).toMatchObject({
        value: 'Drained',
        intent: 'warning',
        reason: 'Drained 2 h ago: disk',
      });
    });

    describe('slurm drain while jobs still run', () => {
      const draining = (host: Partial<Host> = {}) => {
        const input = base();
        return withHost(input, {
          slurm: 'drain',
          draining: true,
          slurmReason: '[supervision] ssh_check_gpu_nvidia,drift',
          slurmReasonAt: input.now - 5 * 60_000,
          ...host,
        });
      };

      it.each([
        [[job(1)], '1 job still runs'],
        [[job(3), job(2), job(1)], '3 jobs still run'],
        // Nothing has given the jobs yet, or they were read after the last one ended.
        [null, 'Jobs still run on it'],
        [[], 'Jobs still run on it'],
      ])('says Draining, and the jobs left: %#', (running, detail) => {
        expect(run(draining(), running).slurm).toMatchObject({
          value: 'Draining',
          intent: 'warning',
          mark: 'drain',
          reason: 'By supervision 5 min ago: ssh_check_gpu_nvidia,drift',
          detail,
        });
      });

      it('waits for the slurmd of a node just resumed', () => {
        expect(run(draining({ slurm: 'resuming', draining: false })).slurm).toMatchObject({
          value: 'Resuming',
          intent: 'warning',
          mark: 'resuming',
          reason: 'Waiting for its slurmd to answer',
          detail: null,
        });
      });

      it('says that Slurm no longer hears the node, after the jobs left', () => {
        expect(run(draining({ notResponding: true }), [job(1)]).slurm).toMatchObject({
          value: 'Draining',
          detail: '1 job still runs · not responding',
        });
        expect(run(draining({ draining: false, notResponding: true })).slurm).toMatchObject({
          value: 'Drained',
          intent: 'warning',
          reason: 'By supervision 5 min ago: ssh_check_gpu_nvidia,drift',
          detail: 'not responding',
        });
      });

      it('with no author, the reason says Draining too', () => {
        const input = draining({ slurmReason: 'disk' });
        expect(run(input).slurm.reason).toBe('Draining 5 min ago: disk');
      });

      it('says Drained once Slurm does, even while the list still has the last job', () => {
        expect(run(draining({ draining: false }), [job(1)]).slurm).toMatchObject({
          value: 'Drained',
          intent: 'warning',
          detail: null,
        });
      });
    });

    it('slurm mix and alloc, in and out of production', () => {
      const input = base();
      expect(run(withHost(input, { slurm: 'mix' })).slurm).toMatchObject({
        value: 'Mixed',
        intent: 'success',
        reason: 'Some CPUs run jobs',
      });
      expect(run(withHost(input, { slurm: 'alloc' })).slurm).toMatchObject({
        value: 'Allocated',
        intent: 'success',
        reason: 'Every CPU runs jobs',
      });
      const packs = { ...input.detail.host.packs, supervision: 'error' as const };
      for (const [slurm, value] of [
        ['idle', 'Idle'],
        ['mix', 'Mixed'],
        ['alloc', 'Allocated'],
      ] as const) {
        expect(run(withHost(input, { slurm, packs })).slurm).toMatchObject({
          value,
          intent: 'warning',
          reason: 'Not drained: new jobs can still start',
          detail: null,
        });
      }
    });

    it('power: off, unknown, and a stale operation', () => {
      const input = base();
      expect(run(withHost(input, { power: 'off' })).power).toMatchObject({
        value: 'Off',
        intent: 'neutral',
        reason: 'The BMC answers, the host is powered off',
      });
      expect(run(withHost(input, { power: 'unknown' })).power).toMatchObject({
        value: 'Unknown',
        intent: 'neutral',
        reason: 'Operation has not read its power state yet',
      });
      const stale = states('never-operation');
      expect(stale.s.power).toMatchObject({
        value: 'Unknown',
        intent: 'neutral',
        reason: noFreshData('operation', dataAt(stale.input, 'operation'), stale.when),
        at: dataAt(stale.input, 'operation'),
      });
    });

    it('power: a pack that answered without it says so, and not that its data is old', () => {
      const input = base();
      const unread = (packs: Host['packs']) => withHost(input, { power: 'unknown', packs });
      // After a restart the pack gives the host as unknown, in an answer of now.
      const notYet = unread({ ...input.detail.host.packs, operation: 'unknown' });
      const asOf = input.sources.operation.asOf;
      expect(run(notYet).power).toEqual({
        intent: 'neutral',
        value: 'Unknown',
        reason: 'Operation has not read its power state yet',
        detail: null,
        at: asOf,
        mark: 'unknown',
      });
      const others = { ...input.detail.host.packs };
      delete others.operation;
      expect(run(unread(others)).power).toMatchObject({
        value: 'Unknown',
        reason: 'Operation does not have this host',
        mark: 'unknown',
      });
      // The same answer once it is old.
      const later = { ...notYet, now: asOf + 24 * 3600_000 };
      expect(run(later).power.reason).toMatch(/^No fresh data from Operation since /);
    });

    it('no probe in the last pass: not "every probe passed"', () => {
      const input = base();
      const supervision = { ...input.detail.supervision, probes: [] };
      const out = run({ ...input, detail: { ...input.detail, supervision } });
      expect(out.supervision.reason).toBe('0 of 0 passed');
    });

    it('alerts: only info alerts firing is neutral; at is the Alertmanager time', () => {
      const input = base();
      const out = run({ ...input, alerts: [alert('Hint', 'firing', 'info', input.now - 60_000)] });
      expect(out.alerts).toMatchObject({
        value: '1 firing',
        intent: 'neutral',
        reason: 'Hint, info, for 1 min',
        at: input.reads.alerts.asOf,
      });
    });

    it('alerts: unknown while they never answered, never "None firing"', () => {
      const input = base();
      const unknown = {
        value: 'Unknown',
        intent: 'neutral',
        reason: 'No data yet from Alertmanager',
        detail: null,
        at: null,
        mark: 'unknown',
      };
      // Whatever the tile says, whose time can be the silences', and with a pending alert of
      // Prometheus or none.
      for (const alerts of [[], [alert('Hint', 'pending', 'info')]]) {
        expect(run({ ...input, alerts, reads: readsAt(null) }).alerts).toEqual(unknown);
      }
    });

    it('alerts: as old as their own read, not as the silences', () => {
      const input = base();
      const reads = { ...input.reads, alerts: { asOf: input.now - 5_000, failure: null } };
      expect(run({ ...input, alerts: [], reads }).alerts).toMatchObject({
        value: 'None firing',
        at: input.now - 5_000,
      });
    });
  });
});
