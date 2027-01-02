import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wholeDetail } from '../data/fixtures/hosts';
import { expand, fold } from '../data/nodeset';
import { actionName } from '../data/actionNames';
import { runAction, type ActionRecord } from '../data/runAction';
import { alertsDay } from './alertsDay';
import { createSimulatorSource } from './index';
import { createDirector } from './director';
import { INVENTORY } from './inventory';
import { gpuSeries, hostSeries } from './metrics';
import { RULES } from './rules';
import { SCENARIOS } from './scenarios';
import { dcgmMetrics, nodeExporterMetrics } from './serialize/exporters';
import { resume } from './slurm-actions';
import { advance, createWorld, host as simHost } from './world';

const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
const ID = 'check_prometheus@node_temperature';

// For the tests that play a scenario through, or run the whole cluster (488 hosts) for minutes of
// simulated time. CPU bound, they take up to 1 s on a workstation and over twice that on a GitHub
// runner, and a short one can pass the default 5 s on a busy machine (0.6 s alone, 6.6 s once).
const RACK_PLAY_TIMEOUT = 20_000;
// The plan scenario played by a presenter who lets 10 or 20 minutes of the cluster run between two
// steps: 600 to 1200 ticks of the whole cluster, under a second here and over twice that on a runner.
const PLAN_LATE_TIMEOUT = 30_000;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

// A source somebody listens to, so its clock runs.
function demo(id: 'gpu' | 'rack') {
  const source = createSimulatorSource();
  const unsubscribe = source.subscribe(() => {});
  source.director.select(id);
  const host = (name: string) => source.getSnapshot().hosts.find((h) => h.name === name)!;
  const step = (n = 1, seconds = 20) => {
    for (let i = 0; i < n; i++) {
      source.director.next();
      vi.advanceTimersByTime(seconds * 1000);
    }
  };
  return { source, host, step, unsubscribe };
}

describe('the rack scenario text', () => {
  it('names the grouped notification, not a group of the Alerts list (which groups by alertname alone)', () => {
    const rack = SCENARIOS.find((s) => s.id === 'rack')!;
    const step = rack.steps.find((s) => s.view === '/alerts')!;
    expect(step.label).toBe('Alertmanager sends one notification for the 32 alerts of the rack');
  });
});

// What the journal holds of the actions, newest first, as [name, text, by] by host.
async function actionsOf(source: ReturnType<typeof createSimulatorSource>, host: string) {
  const page = await source.queryJournal({
    text: '',
    chip: null,
    hosts: [host],
    by: null,
    plan: null,
    since: 0,
    offset: 0,
    limit: 100,
  });
  return page.entries
    .filter((e) => e.kind === 'action')
    .map((e) => [e.action, e.text, e.by])
    .reverse();
}

describe('the alerts of the scenarios', () => {
  it.each(SCENARIOS.map((s) => [s.id, s.steps.length] as const))(
    'have a rule of their name and severity, along the whole %s scenario',
    (id, steps) => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select(id);
      const raised = new Set<string>();
      const read = () => {
        for (const a of world.alerts) raised.add(`${a.name} ${a.severity}`);
      };
      read();
      for (let s = 0; s < steps; s++) {
        source.director.next();
        for (let i = 0; i < 20; i++) {
          vi.advanceTimersByTime(1000);
          read();
        }
      }
      expect(source.director.getState()).toMatchObject({ step: steps - 1, error: null });
      const rules = new Set(RULES.map((r) => `${r.name} ${r.labels.severity}`));
      expect([...raised].filter((alert) => !rules.has(alert))).toEqual([]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('the last hour of alerts', () => {
  const demoWorld = (id: 'gpu' | 'rack') => {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select(id);
    const next = (seconds: number) => {
      source.director.next();
      vi.advanceTimersByTime(seconds * 1000);
    };
    const critical = () => alertsDay(world, world.now).at(-1)!.counts!.critical;
    return { world, next, critical, unsubscribe };
  };

  it(
    'goes up when the rack falls, and keeps its alerts once it is back',
    () => {
      const { world, next, critical, unsubscribe } = demoWorld('rack');
      const before = critical();
      next(20);
      next(20);
      const fallen = critical();
      expect(fallen).toBeGreaterThanOrEqual(before + 32);
      next(120);
      const down = world.alerts.filter((a) => a.name === 'NodeDown' && a.state === 'firing');
      expect(down.length).toBeLessThan(32);
      expect(critical()).toBeGreaterThanOrEqual(fallen);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'keeps the GPU alerts that the last step of the GPU scenario drops',
    () => {
      const { world, next, unsubscribe } = demoWorld('gpu');
      for (let i = 0; i < 8; i++) next(20);
      expect(world.alerts.filter((a) => a.name.startsWith('GPU'))).toEqual([]);
      const keys = world.endedAlerts.map((a) => a.key);
      expect(keys).toContain('GPUXidError|g042');
      expect(keys).toContain('GPUThermalThrottling|g042');
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('the probe on the temperature of a GPU node', () => {
  it.each(SCENARIOS.map((s) => s.id))(
    'fails on no host along the whole %s scenario',
    (id) => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select(id);
      const { steps } = SCENARIOS.find((s) => s.id === id)!;
      for (const { label } of steps) {
        source.director.next();
        vi.advanceTimersByTime(10_000);
        source.act.probe(expand('g[001-064]'), 'jdoe');
        vi.advanceTimersByTime(10_000);
        const failed = world.hosts.filter((h) => ID in h.sup.failed).map((h) => h.inv.name);
        expect(failed, label).toEqual([]);
      }
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'could not check on g042 while it boots, when the presenter does not wait: the scenario ends as it does',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      const g042 = simHost(world, 'g042');
      for (let i = 0; i < 7; i++) source.director.next();
      vi.advanceTimersByTime(3000);
      expect(source.getSnapshot().actions.find((j) => j.action === 'probe')).toMatchObject({
        state: 'success',
        results: { g042: { ok: true, detail: 'g042: 10 of 11 passed, 1 not checked' } },
      });
      expect(g042.sup).toMatchObject({ failed: {}, notChecked: { [ID]: expect.any(String) } });
      source.director.next();
      vi.advanceTimersByTime(20_000);
      expect(source.director.getState()).toMatchObject({ step: 7, error: null });
      expect(source.getSnapshot().hosts.find((h) => h.name === 'g042')).toMatchObject({
        latched: false,
        slurm: expect.not.stringMatching(/drain|down/) as string,
        packs: { supervision: 'ok' },
      });
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('the GPU scenario', () => {
  it(
    "fires each alert its rule's `for` after it started, when the presenter waits",
    () => {
      const { source, step, unsubscribe } = demo('gpu');
      const alert = (name: string) =>
        source.getSnapshot().alerts.find((a) => a.name === name && a.host === 'g042');
      // The seconds are written here, as the scenario reads them from the rules.
      for (const [name, seconds] of [
        ['GPUThermalThrottling', 5],
        ['GPUXidError', 4],
      ] as const) {
        const started = Date.now();
        step(1, seconds - 1);
        expect(alert(name)).toMatchObject({ state: 'pending', since: started });
        vi.advanceTimersByTime(1000);
        expect(alert(name)).toMatchObject({ state: 'firing', since: started + seconds * 1000 });
      }
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'leaves its actions in the journal, by jdoe',
    async () => {
      const { source, step, unsubscribe } = demo('gpu');
      step(8);
      // Probe now is not recorded; the step's acknowledge is, when the probe latched the host.
      const actions = await actionsOf(source, 'g042');
      expect(actions).toEqual([
        ['Acknowledge error', 'GPU 2 off the bus, RMA #4471 opened', 'jdoe'],
        ['Start maintenance', 'GPU swap', 'jdoe'],
        ['Power reset', 'GPU swapped', 'jdoe'],
        ['End maintenance', 'GPU replaced, no probe fails', 'jdoe'],
        ['Resume', 'GPU replaced, no probe fails', 'jdoe'],
      ]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'ends with g042 ok, resumed, and no GPU alert',
    () => {
      const { source, host, step, unsubscribe } = demo('gpu');
      step(8);
      expect(source.director.getState().step).toBe(7);
      expect(host('g042')).toMatchObject({
        latched: false,
        slurm: expect.not.stringMatching(/drain|down/),
        packs: { supervision: 'ok' },
      });
      expect(source.getSnapshot().alerts.filter((a) => a.name.startsWith('GPU'))).toEqual([]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('ends the alerts of GPU 2 with its swap, as the step says', () => {
    const { source, step, unsubscribe } = demo('gpu');
    const gpuAlerts = () =>
      source
        .getSnapshot()
        .alerts.filter((a) => a.name.startsWith('GPU'))
        .map((a) => `${a.name} ${a.state}`);
    step(5, 8);
    expect(gpuAlerts()).toEqual(['GPUThermalThrottling firing', 'GPUXidError firing']);
    step(1, 8);
    expect(gpuAlerts()).toEqual([]);
    unsubscribe();
  });

  it('heats GPU 2, logs the Xid, and fires GPUXidError', async () => {
    const { source, step, unsubscribe } = demo('gpu');
    step(1, 20);
    const { now } = source.getSnapshot();
    const gpus = await source.queryGpuRange({
      metric: 'gpuTemperature',
      host: 'g042',
      start: now - 900_000,
      end: now,
      stepMs: 5000,
    });
    const temps = gpus.find((g) => g.gpu === 2)!.series.points.map((p) => p.v);
    expect(Math.max(...temps.slice(-3))).toBeGreaterThan(Math.min(...temps.slice(-30, -10)) + 10);
    step(1, 1);
    expect(source.getSnapshot().alerts.find((a) => a.name === 'GPUXidError')).toMatchObject({
      state: 'pending',
    });
    step(1, 2);
    expect(source.getSnapshot().alerts.find((a) => a.name === 'GPUXidError')).toMatchObject({
      state: 'firing',
    });
    unsubscribe();
  });

  it(
    "keeps g042's own temperature under its 75 °C threshold, while GPU 2 passes 91 °C",
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      const { steps } = SCENARIOS.find((s) => s.id === 'gpu')!;
      for (let s = 0; s < steps.length; s++) {
        source.director.next();
        vi.advanceTimersByTime(20_000);
      }
      expect(source.director.getState()).toMatchObject({ step: steps.length - 1, error: null });
      // Both rings hold 15 minutes: the whole scenario.
      const highest = (points: [number, number][]) =>
        Math.max(...points.filter(([t, v]) => t > NOW && !Number.isNaN(v)).map(([, v]) => v));
      expect(highest(gpuSeries(world, 'g042', 2, 'gpuTemperature'))).toBeGreaterThan(91);
      expect(highest(hostSeries(world, 'g042', 'temperature'))).toBeLessThan(75);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'holds GPU 2 at the 92 °C it announces from the overheating to the swap, while g042 drains',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      // GPU 2 as dcgm-exporter serves it to the lab's Prometheus, null while g042 does not answer.
      const gpu2 = () => {
        const line = dcgmMetrics(world, 'g042')
          ?.split('\n')
          .find((l) => l.startsWith('DCGM_FI_DEV_GPU_TEMP_CELSIUS{gpu="2"'));
        return line === undefined ? null : Number(line.slice(line.lastIndexOf(' ') + 1));
      };
      // Every second from the end of step 1's 15 s ramp to the swap at step 6.
      const temps: (number | null)[] = [];
      source.director.next();
      vi.advanceTimersByTime(15_000);
      for (let s = 1; s <= 5; s++) {
        if (s > 1) source.director.next();
        for (let i = 0; i < 30; i++) {
          vi.advanceTimersByTime(1000);
          temps.push(gpu2());
        }
      }
      // Step 4 drained g042, whose job goes on: its load heats the three other GPUs, not GPU 2.
      expect(simHost(world, 'g042').slurm).toMatchObject({ drain: true, alloc: 96 });
      // DemoGPUThermalThrottling fires above 85 °C: it keeps a clear margin all along.
      expect(temps).not.toContain(null);
      const read = temps as number[];
      expect(Math.min(...read)).toBeGreaterThan(90);
      expect(Math.max(...read)).toBeLessThan(94);
      // The swapped GPU boots cool: the alert resolves at step 6.
      source.director.next();
      vi.advanceTimersByTime(60_000);
      expect(gpu2()).not.toBeNull();
      expect(gpu2()!).toBeLessThan(85);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'GPU 2 of g042 through the steps',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      const gpu2 = (family: string) => {
        const line = dcgmMetrics(world, 'g042')
          ?.split('\n')
          .find((l) => l.startsWith(`${family}{gpu="2"`));
        return line === undefined ? NaN : Number(line.slice(line.lastIndexOf(' ') + 1));
      };
      source.director.next();
      const replays = gpu2('DCGM_FI_DEV_PCIE_REPLAY_TOTAL');
      vi.advanceTimersByTime(15_000);
      expect(gpu2('DCGM_FI_DEV_GPU_TEMP_CELSIUS')).toBeGreaterThan(91);
      expect(gpu2('DCGM_FI_DEV_GPU_TEMP_CELSIUS')).toBeLessThan(93);
      expect(gpu2('DCGM_FI_DEV_SM_CLOCK_HERTZ')).toBeLessThan(1.5e9);
      expect(gpu2('DCGM_FI_DEV_PCIE_REPLAY_TOTAL')).toBeGreaterThan(replays);
      source.director.next();
      vi.advanceTimersByTime(20_000);
      expect(gpu2('DCGM_FI_DEV_XID_ERROR')).toBe(79);
      expect(gpu2('DCGM_FI_DEV_GPU_UTIL_RATIO')).toBe(0);
      expect(gpu2('DCGM_FI_DEV_FB_USED_BYTES')).toBe(0);
      for (let s = 3; s <= 6; s++) source.director.next();
      vi.advanceTimersByTime(60_000);
      expect(gpu2('DCGM_FI_DEV_XID_ERROR')).toBe(0);
      expect(gpu2('DCGM_FI_DEV_GPU_TEMP_CELSIUS')).toBeLessThan(70);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('step 4 latches g042 and drains it with "supervision: ssh_check_gpu_nvidia,drift"', () => {
    const { source, host, step, unsubscribe } = demo('gpu');
    step(4);
    expect(host('g042')).toMatchObject({
      latched: true,
      slurm: 'drain',
      slurmReason: 'supervision: ssh_check_gpu_nvidia,drift',
    });
    expect(
      source.getSnapshot().events.find((e) => e.host === 'g042' && e.kind === 'Error')
    ).toBeDefined();
    unsubscribe();
  });

  it(
    'the probe names the Xid from step 2, and the drift check the lost GPU at step 4',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      const next = () => {
        source.director.next();
        vi.advanceTimersByTime(20_000);
        source.act.probe(['g042'], 'jdoe');
        vi.advanceTimersByTime(5000);
        return simHost(world, 'g042').sup.failed;
      };
      expect(next().ssh_check_gpu_nvidia).toMatch(/^GPU temperature too high/);
      const xid =
        'Xid GPU errors detected in dmesg\n' +
        'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.';
      expect(next()).toEqual({ ssh_check_gpu_nvidia: xid });
      next();
      const h100 = 'NVIDIA H100 80GB HBM3';
      expect(next()).toEqual({
        ssh_check_gpu_nvidia: xid,
        drift: `gpu: expected 4 (${h100}, ${h100}, ${h100}, ${h100}), found 3 (${h100}, ${h100}, ${h100})`,
      });
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('Probe now once GPU 2 overheats fails ssh_check_gpu_nvidia, and on_fail drains g042 before the Xid', () => {
    const { source, host, step, unsubscribe } = demo('gpu');
    step(1);
    source.act.probe(['g042'], 'jdoe');
    vi.advanceTimersByTime(5000);
    expect(source.getSnapshot().actions.find((j) => j.action === 'probe')).toMatchObject({
      state: 'failed',
      results: { g042: { ok: false, detail: 'g042: failed: ssh_check_gpu_nvidia' } },
    });
    expect(host('g042')).toMatchObject({
      latched: true,
      slurm: 'drain',
      slurmReason: 'supervision: ssh_check_gpu_nvidia',
    });
    expect(source.getSnapshot().alerts.some((a) => a.name === 'GPUXidError')).toBe(false);
    unsubscribe();
  });

  it(
    'its later steps hold after a Probe now drained g042 before the Xid',
    async () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      const next = () => {
        source.director.next();
        vi.advanceTimersByTime(20_000);
      };
      const g042 = () => source.getSnapshot().hosts.find((h) => h.name === 'g042')!;
      const xid = () => source.getSnapshot().alerts.find((a) => a.name === 'GPUXidError');
      const events = (kind: string) =>
        source.getSnapshot().events.filter((e) => e.host === 'g042' && e.kind === kind);
      next();
      source.act.probe(['g042'], 'jdoe');
      vi.advanceTimersByTime(5000);
      expect(g042().latched).toBe(true);

      // Step 2, the Xid, and step 3, its alert.
      next();
      expect(simHost(world, 'g042').xid[2]).toBe(79);
      expect(xid()).toBeDefined();
      next();
      expect(xid()?.state).toBe('firing');

      // Step 4: in error and drained already. The pack writes no second Error and runs no second
      // on_fail while the first is latched, so the drain keeps its reason.
      next();
      expect(Object.keys(simHost(world, 'g042').sup.failed)).toEqual([
        'ssh_check_gpu_nvidia',
        'drift',
      ]);
      expect(events('Error')).toHaveLength(1);
      expect(events('Action')).toHaveLength(1);
      expect(g042()).toMatchObject({
        latched: true,
        slurm: 'drain',
        slurmReason: 'supervision: ssh_check_gpu_nvidia',
      });

      // Step 5: acknowledged, in maintenance. Steps 6 to 8: swapped, probed, back in production.
      next();
      expect(g042()).toMatchObject({ latched: false, packs: { supervision: 'maintenance' } });
      next();
      next();
      expect(simHost(world, 'g042').sup.failed).toEqual({});
      next();
      expect(source.director.getState()).toMatchObject({ step: 7, error: null });
      expect(g042()).toMatchObject({
        latched: false,
        slurm: expect.not.stringMatching(/drain|down/),
        packs: { supervision: 'ok' },
      });
      expect((await actionsOf(source, 'g042')).map(([name]) => name)).toEqual([
        'Acknowledge error',
        'Start maintenance',
        'Power reset',
        'End maintenance',
        'Resume',
      ]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'the training job runs on while g042 drains, until the power reset puts it back in the queue',
    () => {
      const { source, host, step, unsubscribe } = demo('gpu');
      const job = () => {
        const { running, pending } = source.getSnapshot().jobs;
        return {
          running: running.find((j) => j.id === 48107)?.nodes,
          pending: pending.some((j) => j.id === 48107),
        };
      };
      // Step 4 drains the node, step 5 starts its maintenance.
      step(4);
      expect(host('g042')).toMatchObject({ slurm: 'drain', draining: true });
      expect(job()).toEqual({ running: 'g042', pending: false });
      step();
      expect(job()).toEqual({ running: 'g042', pending: false });
      step();
      expect(host('g042')).toMatchObject({ slurm: 'drain', draining: false });
      expect(job()).toEqual({ running: undefined, pending: true });
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'the GPU swap writes its logbook entry on g042',
    () => {
      const { source, step, unsubscribe } = demo('gpu');
      step(5);
      expect(wholeDetail(source.hostDetail('g042')).store.logbook).toEqual([]);
      step(1);
      expect(wholeDetail(source.hostDetail('g042')).store.logbook).toEqual([
        expect.objectContaining({
          text: 'GPU 2 swapped',
          part: 'NVIDIA H100 SXM',
          serial: '1652GPU0042',
          ticket: 'RMA #4471',
          by: 'jdoe',
        }),
      ]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'Reset cluster drops the GPU swap entry: only the seeds remain',
    () => {
      const { source, step, unsubscribe } = demo('gpu');
      step(6);
      expect(wholeDetail(source.hostDetail('g042')).store.logbook).toHaveLength(1);
      source.director.reset();
      // The seeded world has no logbook entry.
      expect(wholeDetail(source.hostDetail('g042')).store.logbook).toEqual([]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'the GPU scenario claims g042 for jdoe at step 5, and the claim ends with its entry after the last step',
    async () => {
      const { source, step, unsubscribe } = demo('gpu');
      const claim = () => source.getSnapshot().board.claimByHost.get('g042');
      step(4);
      expect(claim()).toBeUndefined();
      step(1);
      expect(claim()).toMatchObject({ hosts: ['g042'], by: 'jdoe' });
      // In maintenance until the last step: the store keeps the claim.
      step(2);
      expect(claim()?.by).toBe('jdoe');
      step(1);
      expect(claim()).toBeUndefined();
      const page = await source.queryJournal({
        text: '',
        chip: null,
        hosts: ['g042'],
        by: null,
        plan: null,
        since: 0,
        offset: 0,
        limit: 100,
      });
      const events = page.entries
        .filter((e) => e.kind === 'claim')
        .map((e) => [e.action, e.text, e.by])
        .reverse();
      expect(events).toEqual([
        ['take', '', 'jdoe'],
        ['ended', 'Back in production', 'bbui'],
      ]);
      // The end comes after the return to production.
      const resume = page.entries.find((e) => e.action === 'Resume')!;
      expect(page.entries.find((e) => e.action === 'ended')!.at).toBeGreaterThan(resume.at);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'presenter steps go through Actions: they leave jobs and AUDIT lines',
    () => {
      const { source, step, unsubscribe } = demo('gpu');
      step(5);
      const jobs = source
        .getSnapshot()
        .actions.filter((j) => j.by === 'jdoe' && j.hosts.includes('g042'));
      expect(jobs.map((j) => j.action)).toEqual(
        expect.arrayContaining(['acknowledge', 'maintenance start'])
      );
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

// A presenter who acts by hand leaves nodes that are in production when the last step comes: Slurm
// would refuse to resume them, and the demo would end on a failed job.
describe('the last step after a resume by hand', () => {
  type Demo = ReturnType<typeof demo>;

  // The resumes asked, oldest first.
  const resumes = ({ source }: Demo) =>
    source
      .getSnapshot()
      .actions.filter((a) => a.action === 'resume')
      .map((a) => [fold(a.hosts), a.state])
      .reverse();

  function resumeByHand(played: Demo, names: string[]) {
    played.source.act.resume(names, 'jdoe');
    vi.advanceTimersByTime(10_000);
  }

  function expectEnded({ source }: Demo, steps: number) {
    expect(source.director.getState()).toMatchObject({ step: steps - 1, error: null });
  }

  it(
    'resumes the rest of the rack, without the node already back',
    () => {
      const played = demo('rack');
      played.step(4);
      resumeByHand(played, ['c130']);
      played.step();
      expectEnded(played, 5);
      expect(resumes(played)).toEqual([
        ['c130', 'success'],
        ['c[129,131-160]', 'success'],
      ]);
      played.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'sends no resume when the whole rack is already back',
    () => {
      const played = demo('rack');
      played.step(4);
      resumeByHand(played, expand('c[129-160]'));
      played.step();
      expectEnded(played, 5);
      expect(resumes(played)).toEqual([['c[129-160]', 'success']]);
      expect(played.host('c129').slurmReason).toBe('');
      played.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  // The end of the GPU scenario: g042 out of maintenance, its alerts gone.
  function expectBack(played: Demo) {
    expectEnded(played, 8);
    expect(played.host('g042').packs.supervision).not.toBe('maintenance');
    const gpu = played.source
      .getSnapshot()
      .alerts.filter((a) => a.host === 'g042' && a.name.startsWith('GPU'));
    expect(gpu).toEqual([]);
  }

  it(
    'sends no resume when g042 is already back',
    () => {
      const played = demo('gpu');
      played.step(7);
      resumeByHand(played, ['g042']);
      played.step();
      expectBack(played);
      expect(resumes(played)).toEqual([['g042', 'success']]);
      played.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'sends no resume for g042 when a maintenance by hand kept it from being drained',
    () => {
      const played = demo('gpu');
      played.step();
      played.source.act.maintStart(['g042'], 'mine', 'jdoe');
      played.step(7);
      expectBack(played);
      expect(resumes(played)).toEqual([]);
      played.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

// The nodes of the rack without power: on_fail drained them, and Slurm no longer hears them. c145,
// latched before the scenario, was not drained.
const rackWithoutPower = (name: string) => ({
  power: 'bmc',
  ...(name === 'c145'
    ? { slurm: 'down', notResponding: false }
    : { slurm: 'drain', notResponding: true }),
});

describe('the rack scenario', () => {
  it(
    'records its acknowledge and resume in the journal, by jdoe',
    async () => {
      const { source, step, unsubscribe } = demo('rack');
      step(5);
      const actions = await actionsOf(source, 'c129');
      expect(actions).toEqual([
        ['Acknowledge error', 'rack r05 PDU breaker reset by facilities', 'jdoe'],
        ['Resume', 'rack r05 PDU breaker reset by facilities', 'jdoe'],
      ]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('step 1 puts c[129-160] in NodeDown with one notification', () => {
    const { source, step, unsubscribe } = demo('rack');
    step(1, 20);
    const names = expand('c[129-160]');
    const down = source.getSnapshot().alerts.filter((a) => a.name === 'NodeDown');
    // c212 was already off in the baseline.
    expect(new Set(down.map((a) => a.host))).toEqual(new Set([...names, 'c212']));
    expect(
      source.getSnapshot().notifications.filter((n) => n.title.startsWith('NodeDown'))
    ).toHaveLength(1);
    unsubscribe();
  });

  it('step 1: Supervision cannot reach the rack nodes over SSH, and on_fail drains them for it', () => {
    const { host, step, unsubscribe } = demo('rack');
    step(1, 20);
    expect(host('c129').slurmReason).toBe(
      'supervision: ssh,check_bmc,ssh_check_disk_smart,ssh_check_dmesg_errors,ssh_check_fs_usage,ssh_check_ib_errors,ssh_check_mce_errors,ssh_check_ram_ecc_errors,ssh_check_services,drift'
    );
    unsubscribe();
  });

  it('shows the 32 rack nodes as BMC errors, and leaves c330 as it was', () => {
    const { source, host, step, unsubscribe } = demo('rack');
    const c330 = host('c330');
    step(1, 20);
    const names = expand('c[129-160]');
    for (const name of names) expect(host(name)).toMatchObject(rackWithoutPower(name));
    const snapshot = source.getSnapshot();
    expect(
      snapshot.hosts.filter((h) => names.includes(h.name) && h.packs.operation === 'error')
    ).toHaveLength(32);
    const alerts = snapshot.alerts.filter((a) => a.host !== null && names.includes(a.host));
    expect(new Set(alerts.filter((a) => a.state === 'firing').map((a) => a.name))).toContain(
      'NodeDown'
    );
    // c330 is a BMC error and still running: no NodeDown for it.
    expect(host('c330')).toMatchObject({ power: c330.power, slurm: c330.slurm });
    expect(snapshot.alerts.some((a) => a.name === 'NodeDown' && a.host === 'c330')).toBe(false);
    expect(
      snapshot.alerts.find((a) => a.name === 'NodeBMCUnreachable' && a.host === 'c330')
    ).toBeDefined();
    unsubscribe();
  });

  it(
    "step 3 boots the rack, which stays out of Slurm: on_fail drained 31 nodes, and c145's slurmd still fails",
    () => {
      const { host, step, unsubscribe } = demo('rack');
      // The boots end about 11 s after Next.
      step(3);
      // The others are drained by Supervision's on_fail of step 1; c145, latched before the
      // scenario, is not, and stays down only because its slurmd still fails.
      for (const name of expand('c[129-160]')) {
        expect(host(name)).toMatchObject({
          power: 'on',
          slurm: name === 'c145' ? 'down' : 'drain',
          notResponding: false,
        });
      }
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('Next a second after step 1 still takes all 32 nodes down, in one grouped notification', () => {
    const { source, host, step, unsubscribe } = demo('rack');
    step(1, 1);
    step(1, 20);
    for (const name of expand('c[129-160]')) {
      expect(host(name)).toMatchObject(rackWithoutPower(name));
    }
    const notifications = source
      .getSnapshot()
      .notifications.filter((n) => n.title.startsWith('NodeDown'));
    expect(notifications).toHaveLength(1);
    expect(notifications[0].title).toBe('NodeDown: 32 alerts, one notification');
    unsubscribe();
  });

  it(
    'keeps a rack node resumed during the outage dark: not responding, NodeDown, no node_exporter',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('rack');
      source.director.next();
      vi.advanceTimersByTime(20_000);
      // An operator resumes c130 while its rack has no power: no slurmd can answer.
      resume(world, ['c130'], 'jdoe');
      vi.advanceTimersByTime(1000);
      expect(simHost(world, 'c130').slurm).toMatchObject({ drain: false, down: false });
      const c130 = () => source.getSnapshot().hosts.find((h) => h.name === 'c130')!;
      const nodeDown = () =>
        source.getSnapshot().alerts.find((a) => a.name === 'NodeDown' && a.host === 'c130');
      expect(c130()).toMatchObject({ power: 'bmc', slurm: 'resuming', packs: { slurm: 'error' } });
      expect(nodeDown()?.state).toBe('firing');
      expect(nodeExporterMetrics(world, 'c130')).toBeNull();
      // Slurm's SlurmdTimeout, 300 s, sets it down again.
      vi.advanceTimersByTime(300_000);
      expect(c130()).toMatchObject({ slurm: 'down', slurmReason: 'Not responding' });
      expect(nodeDown()?.state).toBe('firing');
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'ends with the rack in production again but c145, whose slurmd still fails',
    () => {
      const { host, step, unsubscribe } = demo('rack');
      step(5);
      for (const name of ['c129', 'c145', 'c160']) {
        expect(host(name)).toMatchObject({ power: 'on', latched: false });
      }
      for (const name of ['c129', 'c160']) expect(host(name).slurm).not.toMatch(/drain|down/);
      // Resumed, c145 is idle* (not responding) until Slurm's SlurmdTimeout, 300 s, sets it down.
      expect(host('c145')).toMatchObject({ slurm: 'resuming', slurmReason: '' });
      vi.advanceTimersByTime(300_000);
      expect(host('c145')).toMatchObject({ slurm: 'down', slurmReason: 'Not responding' });
      for (const name of ['c129', 'c160']) expect(host(name).slurm).not.toMatch(/drain|down/);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('the scenario of a plan that did not start', () => {
  const MINUTE = 60_000;
  const NODES = expand('c[033-064]');

  function missed() {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select('missed');
    const plan = () =>
      source.getSnapshot().board.plans.find((p) => p.reason === 'rack r02 firmware')!;
    const out = () => NODES.filter((name) => simHost(world, name).sup.maintenance !== null);
    return { world, source, plan, out, unsubscribe };
  }

  it('leaves the plan of the demo to a person, with the reason in its journal', () => {
    const { world, source, plan, out, unsubscribe } = missed();
    const before = out();
    source.director.next();
    expect(source.director.getState().error).toBeNull();
    const dueAt = NOW - 80 * MINUTE;
    expect(plan()).toMatchObject({
      state: 'waiting',
      hosts: NODES,
      startsAt: dueAt,
      endsAt: dueAt + 240 * MINUTE,
      drained: null,
    });
    const entry = world.bbui.entries.find((e) => e.action === 'not started');
    expect(entry).toMatchObject({ by: 'bbui', at: NOW, plan: plan().id });
    expect(entry?.text).toMatch(/^Not started: due at .+ UTC, BBUI was down from .+ to .+ UTC$/);
    expect(out()).toEqual(before);
    unsubscribe();
  });

  it('then jdoe starts it, however soon Next comes, and its end stays', () => {
    const { source, plan, out, unsubscribe } = missed();
    source.director.next();
    const { endsAt } = plan();
    source.director.next();
    expect(plan()).toMatchObject({ state: 'running', startsAt: NOW, endsAt });
    expect(plan().drained).toEqual(plan().maintained);
    vi.advanceTimersByTime(10_000);
    expect(out()).toEqual(NODES);
    unsubscribe();
  });

  const PLAYED =
    'Its plan has already been missed, started or cancelled. "Reset cluster" brings it back.';

  // After its first step the plan still waits; after the second it runs.
  it.each([1, 2])(
    'says how to play it again after step %i, and plays it after a reset',
    (steps) => {
      const { source, plan, unsubscribe } = missed();
      for (let i = 0; i < steps; i++) source.director.next();
      expect(plan().state).toBe(steps === 1 ? 'waiting' : 'running');
      source.director.select('missed');
      source.director.next();
      expect(source.director.getState()).toMatchObject({ step: -1, error: PLAYED });
      source.director.reset();
      source.director.select('missed');
      source.director.next();
      expect(source.director.getState()).toMatchObject({ step: 0, error: null });
      expect(plan().state).toBe('waiting');
      unsubscribe();
    }
  );

  it('leaves alone a plan that the presenter cancelled meanwhile, and refuses to miss it', async () => {
    const { source, plan, unsubscribe } = missed();
    source.director.next();
    await source.store.cancelPlan(plan().id, 'Postponed', 'jdoe');
    source.director.next();
    expect(plan().state).toBe('cancelled');
    expect(source.director.getState()).toMatchObject({ step: 1, error: null });
    source.director.select('missed');
    source.director.next();
    expect(source.director.getState()).toMatchObject({ step: -1, error: PLAYED });
    unsubscribe();
  });
});

describe('the planned maintenance scenario', () => {
  const MINUTE = 60_000;
  const NODES = expand('c[065-068]');
  // What c066's kernel log says once it fails, as c017's does in the baseline.
  const EXT4 = 'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074';

  // The scenario on a world of its own, played through the source as the presenter plays it.
  function planned() {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select('plan');
    const step = (n = 1, seconds = 20) => {
      for (let i = 0; i < n; i++) {
        source.director.next();
        vi.advanceTimersByTime(seconds * 1000);
      }
    };
    // Its plan, as the board gives it: the newest on c[065-068].
    const plan = () =>
      source
        .getSnapshot()
        .board.plans.filter((p) => fold(p.hosts) === fold(NODES))
        .at(-1);
    // How the plan's steps sign, in the drain reason and the maintenance.
    const signed = () => `BIOS 2.19 update (plan ${plan()!.id}, jdoe)`;
    const state = (name: string) => {
      const h = simHost(world, name);
      return { drained: h.slurm!.drain, reason: h.slurm!.reason, maintenance: h.sup.maintenance };
    };
    // The plan's journal entries, oldest first, as [action, nodes, by].
    const entries = async () => {
      const page = await source.queryJournal({
        text: '',
        chip: null,
        hosts: [],
        by: null,
        plan: plan()!.id,
        since: 0,
        offset: 0,
        limit: 100,
      });
      return page.entries.map((e) => [e.action, fold(e.hosts), e.by]).reverse();
    };
    return { world, source, step, plan, signed, state, entries, unsubscribe };
  }

  it('names its four steps, the last one opening Back today', () => {
    const scenario = SCENARIOS.find((s) => s.id === 'plan')!;
    expect(scenario.title).toBe('Planned maintenance on c[065-068]');
    expect(scenario.steps.map((s) => s.label)).toEqual([
      'jdoe plans an Update on c[065-068], 10 minutes ahead, for 10 minutes',
      'The plan starts',
      'The plan ends',
      'Back in production',
    ]);
    // Only the view changes: Back today lists what the plan's end brought back.
    expect(scenario.steps[3]).toMatchObject({
      label: 'Back in production',
      view: '/operations?stage=back',
    });
  });

  it(
    "c[065-068] are drained, then in maintenance, then back on the plan's record, with the journal entries",
    async () => {
      const play = planned();
      play.step(1);
      // An Update that drains at its start, 10 minutes ahead, for 10 minutes, by jdoe.
      expect(play.plan()).toMatchObject({
        kind: 'update',
        hosts: NODES,
        reason: 'BIOS 2.19 update',
        drainAt: NOW + 10 * MINUTE,
        startsAt: NOW + 10 * MINUTE,
        endsAt: NOW + 20 * MINUTE,
        assignee: 'jdoe',
        by: 'jdoe',
        state: 'scheduled',
      });
      for (const name of NODES)
        expect(play.state(name)).toMatchObject({ drained: false, maintenance: null });

      // The start moves to now: the plan drains its nodes, then starts their maintenance, as bbui.
      play.step(1);
      expect(play.plan()).toMatchObject({ state: 'running', startsAt: NOW + 20_000 });
      for (const name of NODES) {
        expect(play.state(name)).toEqual({
          drained: true,
          reason: `[bbui] ${play.signed()}`,
          maintenance: { since: NOW + 20_000, by: 'bbui', reason: play.signed() },
        });
      }

      // The end moves to now: every probe passes, and the plan brings the four back on its record.
      play.step(1);
      expect(play.plan()).toMatchObject({ state: 'ended', held: [] });
      for (const name of NODES)
        expect(play.state(name)).toMatchObject({ drained: false, maintenance: null });
      expect(await play.entries()).toEqual([
        ['created', 'c[065-068]', 'jdoe'],
        ['drained', 'c[065-068]', 'bbui'],
        ['Start maintenance', 'c[065-068]', 'bbui'],
        ['End maintenance', 'c[065-068]', 'bbui'],
        ['Resume', 'c[065-068]', 'bbui'],
        ['ended', 'c[065-068]', 'bbui'],
      ]);

      // Back today holds the plan's return, out since its drain.
      play.step(1);
      expect(play.source.director.getState()).toMatchObject({ step: 3, error: null });
      const back = play.source
        .getSnapshot()
        .board.back.filter((e) => e.kind === 'plan')
        .map((e) => [e.action, fold(e.hosts), e.outSince]);
      expect(back).toEqual(
        expect.arrayContaining([
          ['End maintenance', 'c[065-068]', NOW + 20_000],
          ['Resume', 'c[065-068]', NOW + 20_000],
        ])
      );
      expect(back).toHaveLength(2);
      play.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'a node made to fail stays in maintenance and drained, and the plan is held with it',
    async () => {
      const play = planned();
      play.step(2);
      // c066's kernel log fills with errors during the maintenance, and still does at the end's probe.
      simHost(play.world, 'c066').faults.ssh_check_dmesg_errors = EXT4;
      play.step(1);
      expect(play.plan()).toMatchObject({ state: 'held', held: ['c066'] });
      expect(play.state('c066')).toMatchObject({
        drained: true,
        maintenance: { by: 'bbui', reason: play.signed() },
      });
      for (const name of ['c065', 'c067', 'c068']) {
        expect(play.state(name)).toMatchObject({ drained: false, maintenance: null });
      }
      expect((await play.entries()).slice(3)).toEqual([
        ['End maintenance', 'c[065,067-068]', 'bbui'],
        ['Resume', 'c[065,067-068]', 'bbui'],
        ['held', 'c066', 'bbui'],
      ]);
      play.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'Next right after "The plan starts" ends the plan, with no error',
    () => {
      const play = planned();
      play.step(1);
      // No tick between the two steps: the start returns with the plan running.
      play.source.director.next();
      expect(play.plan()!.state).toBe('running');
      play.source.director.next();
      expect(play.source.director.getState()).toMatchObject({ step: 2, error: null });
      vi.advanceTimersByTime(20_000);
      expect(play.plan()).toMatchObject({ state: 'ended', held: [] });
      for (const name of NODES) {
        expect(play.state(name)).toMatchObject({ drained: false, maintenance: null });
      }
      play.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  // The world runs on while the presenter talks: past 10 minutes the plan starts on its own, past
  // 20 it ends. A step whose work the plan did already does nothing, and the script goes on.
  it(
    '"The plan starts" after the plan started on its own does nothing, and the plan still ends',
    () => {
      const play = planned();
      play.step(1);
      vi.advanceTimersByTime(10 * MINUTE + 1000);
      expect(play.plan()!.state).toBe('running');
      play.source.director.next();
      play.source.director.next();
      expect(play.source.director.getState()).toMatchObject({ step: 2, error: null });
      vi.advanceTimersByTime(20_000);
      expect(play.plan()).toMatchObject({ state: 'ended', held: [] });
      play.unsubscribe();
    },
    PLAN_LATE_TIMEOUT
  );

  it(
    '"The plan ends" after the plan ended on its own does nothing, and the script goes on',
    () => {
      const play = planned();
      play.step(2);
      vi.advanceTimersByTime(20 * MINUTE);
      expect(play.plan()!.state).toBe('ended');
      const entries = play.world.bbui.entries.length;
      play.source.director.next();
      expect(play.source.director.getState()).toMatchObject({ step: 2, error: null });
      expect(play.world.bbui.entries).toHaveLength(entries);
      play.source.director.next();
      expect(play.source.director.getState()).toMatchObject({ step: 3, error: null });
      play.unsubscribe();
    },
    PLAN_LATE_TIMEOUT
  );

  it(
    'finds its plan in the world: after Reset cluster it plays again on the new one',
    () => {
      const play = planned();
      play.step(1);
      play.source.director.reset();
      expect(play.plan()).toBeUndefined();
      play.source.director.select('plan');
      play.step(2);
      expect(play.plan()).toMatchObject({ state: 'running' });
      expect(play.source.director.getState().error).toBeNull();
      play.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('the Director', () => {
  it('autoplay with a manual step in between still runs one step per 7 s', () => {
    const { source, unsubscribe } = demo('gpu');
    source.director.autoplay(true);
    vi.advanceTimersByTime(3000);
    source.director.next();
    expect(source.director.getState().step).toBe(1);
    vi.advanceTimersByTime(6900);
    expect(source.director.getState().step).toBe(1);
    vi.advanceTimersByTime(100);
    expect(source.director.getState().step).toBe(2);
    vi.advanceTimersByTime(7000);
    expect(source.director.getState().step).toBe(3);
    unsubscribe();
  });

  it('a step a pack refuses stops autoplay and says why, without breaking the world timers', () => {
    const world = createWorld(NOW);
    const act = new Proxy({} as never, {
      get: (_, name) => () => {
        if (name === 'maintStart') throw new Error('c001 is busy');
        return 'job';
      },
    });
    // `runAction` as `createSimulatorSource` calls it, with a stand-in env: it sends, then journals
    // what the pack took.
    const recorded: string[] = [];
    const env = {
      act,
      outSince: () => null,
      record: async (e: ActionRecord) => recorded.push(e.action),
    };
    const director = createDirector({
      scenarios: SCENARIOS,
      world: () => world,
      run: (request, user) => runAction(env, request, user).id,
      store: act,
      publish: () => {},
      rebuild: () => {},
      identify: () => {},
    });
    director.select('gpu');
    director.autoplay(true);
    expect(() => {
      for (let t = 1; t <= 6; t++) advance(world, NOW + t * 7000);
    }).not.toThrow();
    expect(director.getState()).toMatchObject({ step: 3, auto: false, error: 'c001 is busy' });
    // Step 5 acknowledges g042, which the pack takes, then starts its maintenance, which it refuses:
    // only the acknowledge reaches the journal.
    expect(recorded).toEqual([actionName('supervision', 'acknowledge')]);
    director.next();
    expect(director.getState().error).toBe('c001 is busy');
    director.select('rack');
    expect(director.getState().error).toBeNull();
  });

  // Next pressed `gapMs` apart through a whole scenario, then the world left to run: what the
  // presenter's last screen shows, and what supervision wrote on the way.
  function played(id: 'gpu' | 'rack', gapMs: number) {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select(id);
    const steps = source.director.scenarios.find((s) => s.id === id)!.steps.length;
    for (let i = 0; i < steps; i++) {
      source.director.next();
      vi.advanceTimersByTime(gapMs);
    }
    vi.advanceTimersByTime(60_000);
    const onFail = (name: string) =>
      world.events.filter(
        (e) => e.host === name && e.kind === 'Action' && e.text === 'on_fail exited with code 0'
      ).length;
    return { world, source, onFail, unsubscribe };
  }

  it.each([0, 1000])(
    'presses Next through the GPU scenario %i ms apart: the drain beat happens once, g042 ends in production',
    (gap) => {
      const { world, source, onFail, unsubscribe } = played('gpu', gap);
      const g042 = source.getSnapshot().hosts.find((h) => h.name === 'g042')!;
      expect(simHost(world, 'g042').heat).toBe(0);
      expect(onFail('g042')).toBe(1);
      expect(g042).toMatchObject({ latched: false, packs: { supervision: 'ok' }, power: 'on' });
      expect(simHost(world, 'g042').sup.maintenance).toBeNull();
      expect(g042.slurm).not.toMatch(/drain|down/);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it.each([0, 1000])(
    'presses Next through the rack scenario %i ms apart: the rack ends in production, on_fail as when it is played slowly',
    (gap) => {
      const slow = played('rack', 20_000);
      const fast = played('rack', gap);
      // A node with a fault of its own in the baseline (c145) fails again after the acknowledge:
      // that is the supervision loop, not the step.
      const baseline = createWorld(NOW);
      const healthy = expand('c[129-160]').filter(
        (name) => Object.keys(simHost(baseline, name).faults).length === 0
      );
      expect(healthy.length).toBeGreaterThan(20);
      for (const name of healthy) {
        const h = simHost(fast.world, name);
        expect(h.sup.maintenance).toBeNull();
        expect(fast.source.getSnapshot().hosts.find((x) => x.name === name)!.slurm).not.toMatch(
          /drain|down/
        );
        expect(fast.onFail(name)).toBe(slow.onFail(name));
      }
      expect(healthy.some((name) => slow.onFail(name) > 0)).toBe(true);
      slow.unsubscribe();
      fast.unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('switching scenario cancels the timed effects of the one before', () => {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select('gpu');
    source.director.next();
    source.director.select('rack');
    vi.advanceTimersByTime(30_000);
    expect(simHost(world, 'g042').heat).toBe(0);
    unsubscribe();
  });

  it('switching scenario cancels an on_fail the probe step started', () => {
    const world = createWorld(NOW);
    const source = createSimulatorSource(world);
    const unsubscribe = source.subscribe(() => {});
    source.director.select('gpu');
    for (let i = 0; i < 4; i++) source.director.next();
    source.director.select('rack');
    vi.advanceTimersByTime(30_000);
    expect(simHost(world, 'g042').slurm).toMatchObject({ drain: false });
    unsubscribe();
  });

  it(
    'freezing Operation turns ok hosts unknown after the stale threshold',
    () => {
      const { source, host, unsubscribe } = demo('gpu');
      expect(host('c001').packs.operation).toBe('ok');
      source.director.freezeOperation(true);
      // The baseline read is 21 s old: three refreshes (180 s) have not passed yet.
      vi.advanceTimersByTime(150_000);
      expect(host('c001').packs.operation).toBe('ok');
      vi.advanceTimersByTime(40_000);
      expect(host('c001').packs.operation).toBe('unknown');
      source.director.freezeOperation(false);
      expect(host('c001').packs.operation).toBe('ok');
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'autoplay runs a step every 7 s and stops at the end',
    () => {
      const { source, unsubscribe } = demo('rack');
      source.director.autoplay(true);
      expect(source.director.getState().step).toBe(0);
      vi.advanceTimersByTime(7000);
      expect(source.director.getState().step).toBe(1);
      vi.advanceTimersByTime(4 * 7000);
      expect(source.director.getState()).toMatchObject({ step: 4, auto: false });
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it('autoplay off cancels the step that was waiting', () => {
    const { source, unsubscribe } = demo('rack');
    source.director.autoplay(true);
    source.director.autoplay(false);
    vi.advanceTimersByTime(30_000);
    expect(source.director.getState().step).toBe(0);
    unsubscribe();
  });

  it('reset gives back the baseline, same seed', () => {
    const { source, host, step, unsubscribe } = demo('rack');
    const before = JSON.stringify(source.getSnapshot().hosts.map((h) => [h.name, h.fed]));
    step(1, 20);
    expect(host('c129').power).toBe('bmc');
    source.director.reset();
    expect(source.director.getState()).toMatchObject({ scenario: null, step: -1, frozen: false });
    expect(host('c129').power).toBe('on');
    expect(source.getSnapshot().notifications).toEqual([]);
    expect(JSON.stringify(source.getSnapshot().hosts.map((h) => [h.name, h.fed]))).toBe(before);
    unsubscribe();
  });
});

describe('upAt and xid', () => {
  it(
    'the GPU scenario sets the Xid of GPU 2 of g042, and the swap clears it',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('gpu');
      for (let i = 0; i < 2; i++) {
        source.director.next();
        vi.advanceTimersByTime(20_000);
      }
      expect(simHost(world, 'g042').xid).toEqual([0, 0, 79, 0]);
      for (let i = 0; i < 4; i++) {
        source.director.next();
        vi.advanceTimersByTime(20_000);
      }
      expect(simHost(world, 'g042').xid).toEqual([0, 0, 0, 0]);
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );

  it(
    'the rack scenario boots the rack again: every upAt is later than the step',
    () => {
      const world = createWorld(NOW);
      const source = createSimulatorSource(world);
      const unsubscribe = source.subscribe(() => {});
      source.director.select('rack');
      for (let i = 0; i < 2; i++) {
        source.director.next();
        vi.advanceTimersByTime(20_000);
      }
      const before = expand('c[129-160]').map((n) => simHost(world, n).upAt);
      const stepAt = world.now;
      source.director.next();
      vi.advanceTimersByTime(20_000);
      expand('c[129-160]').forEach((n, i) => {
        expect(simHost(world, n).upAt).toBeGreaterThan(stepAt);
        expect(simHost(world, n).upAt).toBeGreaterThan(before[i]);
      });
      unsubscribe();
    },
    RACK_PLAY_TIMEOUT
  );
});

describe('what each step says, for the lab', () => {
  const ALERTS = [
    [
      { name: 'DemoGPUThermalThrottling', hosts: 'g042' },
      { name: 'DemoGPUXidError', hosts: 'g042' },
      { name: 'DemoGPUXidError', hosts: 'g042' },
      { name: 'BlueBanquiseHostError', hosts: 'g042' },
      null,
      { name: 'HostSystemReboot', hosts: 'g042' },
      null,
      null,
    ],
    [
      { name: 'DemoHostDown', hosts: 'c[129-160]' },
      { name: 'DemoHostDown', hosts: 'c[129-160]' },
      { name: 'HostSystemReboot', hosts: 'c[129-160]' },
      null,
      null,
    ],
    [null, null, null, null],
    [null, null],
  ];

  it('every step says what must appear, in one sentence', () => {
    for (const scenario of SCENARIOS) {
      for (const step of scenario.steps) {
        const { text } = step.expect;
        expect(text, step.label).not.toBe('');
        expect(text, step.label).not.toContain('\n');
        expect(text.endsWith('.'), step.label).toBe(true);
        expect(text.length, step.label).toBeLessThanOrEqual(160);
      }
    }
  });

  it('the alerts of the steps, in order', () => {
    expect(SCENARIOS.map((s) => s.steps.map((st) => st.expect.alert ?? null))).toEqual(ALERTS);
  });

  it("a step's alert names hosts of the inventory", () => {
    const known = new Set(INVENTORY.map((h) => h.name));
    for (const scenario of SCENARIOS) {
      for (const step of scenario.steps) {
        if (step.expect.alert === undefined) continue;
        const names = expand(step.expect.alert.hosts);
        expect(names.length, step.label).toBeGreaterThan(0);
        for (const name of names) expect(known.has(name), `${step.label}: ${name}`).toBe(true);
      }
    }
  });

  it("c145 is the one host of the rack with a fault at the baseline, as the rack's sentences say", () => {
    const w = createWorld(NOW);
    const faulty = expand('c[129-160]').filter(
      (name) => Object.keys(simHost(w, name).faults).length > 0
    );
    expect(faulty).toEqual(['c145']);
  });
});
