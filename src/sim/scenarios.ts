// The scenarios of the Director. A step that only the world can do (a GPU overheating, a log line, a
// rack losing power) acts on the world; a step the presenter does in the UI goes through `runAction`
// as a click does, by `jdoe`, so it lands in the journal. A plan goes through the store, as the plan
// dialog sends it, and so do its start and its end: the store that has the plan runs them.
import { expand, fold } from '../data/nodeset';
import { actionName } from '../data/actionNames';
import type { PlanInput } from '../data/plans';
import type { ActionRequest } from '../data/runAction';
import type { BbuiLogbookPost } from '../data/wire';
import { keepEnded } from './alertsDay';
import { GPU_MODEL, xidLine } from './gpus';
import { bootSequence, consolePush, NO_BMC } from './operation';
import { endPlanNow, movePlan, missPlan, startPlan, startPlanNow } from './planner';
import { forMs } from './rules';
import { loseNode, restoreNode } from './slurm';
import { resumable } from './slurm-actions';
import { probePass } from './supervision';
import { advance, after, host, type SimAlert, type World } from './world';

/** The presenter's user in the audit trail. */
const PRESENTER = 'jdoe';
const RACK = 'c[129-160]';
const GPU_HOST = 'g042';
/** The GPU that falls off the bus: GPU 2, as the Xid names it. */
const GPU = 2;

const supervision = (
  action: string,
  hosts: string[],
  reason: string,
  send: ActionRequest['send']
): ActionRequest => ({ name: actionName('supervision', action), hosts, reason, send });

const probeRequest = (hosts: string[]): ActionRequest =>
  supervision('probe', hosts, '', (a) => a.probe(hosts, PRESENTER));

const resumeRequest = (hosts: string[], reason: string): ActionRequest => ({
  name: actionName('slurm', 'resume'),
  hosts,
  reason,
  send: (a) => a.resume(hosts, PRESENTER),
});

// Slurm refuses to resume a node in production, and the presenter may have resumed some by hand:
// only the others are sent, and nothing when there are none.
function resumeOut(w: World, run: ScenarioContext['run'], hosts: string[], reason: string): void {
  const out = hosts.filter((name) => resumable(host(w, name)));
  if (out.length > 0) run(resumeRequest(out, reason), PRESENTER);
}

/**
 * The store writes the scenarios make. They answer at once, unlike those of `StoreActions`: the
 * Director replays minutes of the world in one go, and a write refused stops its step.
 */
export interface ScenarioStore {
  /** The hosts taken. */
  claim(hosts: string[], user: string, takeOver: boolean): string[];
  /** The id of the entry. */
  addLogbookEntry(host: string, entry: BbuiLogbookPost, user: string): string;
  /** The id of the plan. */
  plan(input: PlanInput, user: string): string;
  /** The scenario's plan, the last it made, starts now. One that has started is left as it is. */
  planStarts(): void;
  /** The scenario's plan ends now, if it runs. */
  planEnds(): void;
}

interface ScenarioContext {
  w: World;
  /** Sends an action through `runAction` and returns the job id (a probe is not journalled). */
  run: (request: ActionRequest, user: string) => string;
  store: ScenarioStore;
  /**
   * Runs `run` in `ms` of world time, or at once when the next step comes first, so the step
   * always reaches its end state. Another scenario or a reset drops what is pending.
   */
  later: (ms: number, run: (w: World) => void) => void;
}

/** A lab alert a step makes fire: `name` is a Prometheus alerting rule, `hosts` a node set. */
export type StepAlert = { name: string; hosts: string };

type StepExpect = { text: string; alert?: StepAlert };

interface ScenarioStep {
  label: string;
  /** The route the Director follows to, when Follow is on. */
  view?: string;
  /**
   * What the lab's control page and `make lab-scenario` say of the step once it has run. The alert
   * is a lab rule (`lab/config/demo.yml`, the prod rules, `bluebanquise.yml`), so the browser does
   * not read it.
   */
  expect: StepExpect;
  /** Absent for a step that only changes what the presenter looks at. */
  run?: (ctx: ScenarioContext) => void;
}

export interface Scenario {
  id: 'gpu' | 'rack' | 'plan' | 'missed';
  title: string;
  desc: string;
  steps: ScenarioStep[];
}

// Moves the heat of the host's GPU 2 to `to` degrees in `ms`, a degree at a time, on the world clock.
function ramp({ w, later }: ScenarioContext, name: string, to: number, ms: number): void {
  const h = host(w, name);
  const from = h.heat;
  const n = Math.max(1, Math.abs(Math.round(to - from)));
  for (let k = 1; k <= n; k++) {
    later((k * ms) / n, () => (h.heat = from + ((to - from) * k) / n));
  }
}

const log = (w: World, level: 'warning' | 'error', text: string) =>
  w.logs.push({ ts: w.now, host: GPU_HOST, unit: 'kernel', level, text });

// Starts an alert on the GPU host: it fires once its rule's `for` has passed.
const raise = (w: World, alert: Pick<SimAlert, 'name' | 'severity' | 'summary'>) =>
  w.alerts.push({
    ...alert,
    host: GPU_HOST,
    since: w.now,
    state: 'pending',
    fireAt: w.now + forMs(alert),
    derived: false,
  });

const gpuAlerts = (w: World) =>
  w.alerts.filter((a) => a.host === GPU_HOST && a.name.startsWith('GPU'));

// `count` GPUs, as the drift check of the pack writes them (lib/drift.py): each one by its name.
const gpuList = (count: number) => `${count} (${Array(count).fill(GPU_MODEL).join(', ')})`;
const LOST_GPU = `gpu: expected ${gpuList(4)}, found ${gpuList(3)}`;

const XID = xidLine(GPU, 79);

const gpu: Scenario = {
  id: 'gpu',
  title: 'GPU failure on g042',
  desc: 'One incident, followed end to end without leaving the UI.',
  steps: [
    {
      label: 'GPU 2 of g042 overheats',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `GPU 2 of ${GPU_HOST} passes 85 °C: DemoGPUThermalThrottling on ${GPU_HOST}, warning, after 20 s.`,
        alert: { name: 'DemoGPUThermalThrottling', hosts: GPU_HOST },
      },
      run: (ctx) => {
        const { w } = ctx;
        ramp(ctx, GPU_HOST, 24, 15_000);
        ctx.later(3500, () =>
          log(
            w,
            'warning',
            'NVRM: GPU 0000:c1:00.0: clocks throttled, thermal slowdown active (92 C)'
          )
        );
        raise(w, {
          name: 'GPUThermalThrottling',
          severity: 'warning',
          summary: 'GPU 2 of g042 throttles at 92 °C',
        });
      },
    },
    {
      label: 'Xid 79: the GPU falls off the bus',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `An Xid 79 line from the kernel of ${GPU_HOST}, then DemoGPUXidError on ${GPU_HOST}, critical, after 10 s.`,
        alert: { name: 'DemoGPUXidError', hosts: GPU_HOST },
      },
      // GPU 2 keeps its heat until the swap: the scenario says it throttles at 92 °C all along.
      run: ({ w }) => {
        const h = host(w, GPU_HOST);
        h.xid[GPU] = 79;
        log(w, 'error', XID);
        consolePush(w, h, `[48211.402917] ${XID}`);
        consolePush(
          w,
          h,
          '[48211.402990] NVRM: GPU 0000:c1:00.0: GPU is lost. Reboot the system to recover this GPU'
        );
        raise(w, {
          name: 'GPUXidError',
          severity: 'critical',
          summary: 'Xid 79 on g042 GPU 2: GPU has fallen off the bus',
        });
      },
    },
    {
      label: 'Alertmanager fires GPUXidError',
      view: '/',
      expect: {
        text: `DemoGPUXidError firing on ${GPU_HOST}, and Alertmanager's notification of it once group_wait (45 s) has passed.`,
        alert: { name: 'DemoGPUXidError', hosts: GPU_HOST },
      },
      run: ({ w }) => {
        for (const a of gpuAlerts(w)) if (a.state === 'pending') a.fireAt = w.now;
      },
    },
    {
      label: 'Supervision probe fails, on_fail drains g042',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `${GPU_HOST} in error in Supervision and draining in Slurm while its job goes on, GPU 2 still at 92 °C: BlueBanquiseHostError on ${GPU_HOST}, critical, 1 min after the error.`,
        alert: { name: 'BlueBanquiseHostError', hosts: GPU_HOST },
      },
      run: ({ w, later }) => {
        const h = host(w, GPU_HOST);
        // ssh_check_gpu_nvidia fails too, on the Xid of step 2.
        h.faults.drift = LOST_GPU;
        probePass(w, h, w.now, later);
      },
    },
    {
      label: 'Operator acknowledges and starts maintenance',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `${GPU_HOST} acknowledged and in maintenance in Supervision: BlueBanquiseHostError on ${GPU_HOST} resolves.`,
      },
      // jdoe takes it first: the item walks Detected, Assigned, In maintenance, then Back today,
      // and the store ends the claim once g042 is back.
      run: ({ w, run, store }) => {
        store.claim([GPU_HOST], PRESENTER, false);
        const h = host(w, GPU_HOST);
        if (h.sup.latched) {
          const reason = 'GPU 2 off the bus, RMA #4471 opened';
          run(
            supervision('acknowledge', [GPU_HOST], reason, (a) =>
              a.ack([GPU_HOST], reason, PRESENTER)
            ),
            PRESENTER
          );
        }
        if (h.sup.maintenance === null) {
          run(
            supervision('maintenance start', [GPU_HOST], 'GPU swap', (a) =>
              a.maintStart([GPU_HOST], 'GPU swap', PRESENTER)
            ),
            PRESENTER
          );
        }
      },
    },
    {
      label: 'GPU swapped, power reset through the BMC',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `${GPU_HOST} reboots, which puts its job back in the queue: DemoGPUThermalThrottling and DemoGPUXidError resolve, then HostSystemReboot on ${GPU_HOST}, warning, after 1 min.`,
        alert: { name: 'HostSystemReboot', hosts: GPU_HOST },
      },
      run: ({ w, run, store }) => {
        const h = host(w, GPU_HOST);
        delete h.faults.drift;
        h.heat = 0;
        h.xid[GPU] = 0;
        // The rules no longer match the GPU that replaces it: Prometheus drops their alerts.
        const gone = gpuAlerts(w);
        w.alerts = w.alerts.filter((a) => !gone.includes(a));
        keepEnded(w, gone, w.now);
        run(
          {
            name: actionName('operation', 'power reset'),
            hosts: [GPU_HOST],
            reason: 'GPU swapped',
            send: (a) => a.power([GPU_HOST], 'reset', PRESENTER),
          },
          PRESENTER
        );
        store.addLogbookEntry(
          GPU_HOST,
          {
            text: 'GPU 2 swapped',
            part: 'NVIDIA H100 SXM',
            serial: '1652GPU0042',
            ticket: 'RMA #4471',
          },
          PRESENTER
        );
      },
    },
    {
      label: 'Probe now: no probe fails',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `Every probe of ${GPU_HOST} passes in Supervision, or none fails while it still boots: its temperature is then not checked.`,
      },
      run: ({ run }) => {
        run(probeRequest([GPU_HOST]), PRESENTER);
      },
    },
    {
      label: 'Back to production: end maintenance, resume',
      view: `/hosts/${GPU_HOST}`,
      expect: {
        text: `${GPU_HOST} out of maintenance and resumed in Slurm, back in production.`,
      },
      run: ({ w, run }) => {
        const reason = 'GPU replaced, no probe fails';
        if (host(w, GPU_HOST).sup.maintenance !== null) {
          run(
            supervision('maintenance stop', [GPU_HOST], reason, (a) =>
              a.maintStop([GPU_HOST], reason, PRESENTER)
            ),
            PRESENTER
          );
        }
        resumeOut(w, run, [GPU_HOST], reason);
      },
    },
  ],
};

const rackHosts = () => expand(RACK);

const rack: Scenario = {
  id: 'rack',
  title: 'Rack r05 power loss',
  desc: '32 compute nodes go dark at once: scale, grouping, node sets.',
  steps: [
    {
      label: 'Rack r05 (c[129-160]) loses power',
      view: '/',
      expect: {
        text: `${RACK} stop answering: DemoHostDown on the 32 hosts, critical, after 15 s, their BMC alerts inhibited.`,
        alert: { name: 'DemoHostDown', hosts: RACK },
      },
      // A rack without power takes the BMCs with it: the nodes are down for Slurm, and their BMC
      // does not answer (check_bmc fails by itself).
      run: ({ later }) =>
        rackHosts().forEach((name, i) =>
          later(i * 90, (w) => {
            const h = host(w, name);
            h.power = { state: 'bmc', detail: NO_BMC, lost: true };
            loseNode(w, h);
            probePass(w, h, w.now, later);
          })
        ),
    },
    {
      label: 'Alertmanager sends one notification for the 32 alerts of the rack',
      view: '/alerts',
      expect: {
        text: 'One notification for rack r05: DemoHostDown with its 32 alerts, once group_wait (45 s) has passed.',
        alert: { name: 'DemoHostDown', hosts: RACK },
      },
    },
    {
      label: 'Power is back, the nodes boot',
      view: '/',
      expect: {
        text: `DemoHostDown resolves as ${RACK} answer again, then HostSystemReboot on them, warning, after 1 min.`,
        alert: { name: 'HostSystemReboot', hosts: RACK },
      },
      run: ({ later }) =>
        rackHosts().forEach((name, i) =>
          later(i * 70, (w) => {
            const h = host(w, name);
            h.power = { state: 'on', detail: '' };
            const up = bootSequence(w, h, 0);
            after(w, up, () => {
              if (h.power.state === 'on') restoreNode(w, h);
            });
          })
        ),
    },
    {
      label: 'Probe the whole rack at once',
      view: '/',
      expect: {
        text: `The probes of ${RACK} pass but c145's, whose slurmd failed before the scenario, and Supervision keeps them latched until they are acknowledged.`,
      },
      run: ({ run }) => {
        run(probeRequest(rackHosts()), PRESENTER);
      },
    },
    {
      label: 'Acknowledge and resume c[129-160]',
      view: '/slurm',
      expect: {
        text: `BlueBanquiseHostError resolves on ${RACK} but c145, whose slurmd still fails; the resume puts 31 nodes back in Slurm, c145 not responding, down after 5 min.`,
      },
      run: ({ w, run }) => {
        const hosts = rackHosts();
        const latched = hosts.filter((name) => host(w, name).sup.latched);
        const reason = 'rack r05 PDU breaker reset by facilities';
        if (latched.length > 0) {
          run(
            supervision('acknowledge', latched, reason, (a) => a.ack(latched, reason, PRESENTER)),
            PRESENTER
          );
        }
        resumeOut(w, run, hosts, reason);
      },
    },
  ],
};

const MINUTE = 60_000;
const PLAN_HOSTS = 'c[065-068]';
const PLAN_REASON = 'BIOS 2.19 update';

// The scenario's plan: the newest on its nodes with its reason, found in the world, so Reset
// cluster, which builds a new world, leaves nothing behind.
function scenarioPlan(w: World) {
  const plan = w.bbui.plans
    .filter((p) => p.reason === PLAN_REASON && fold(p.hosts) === PLAN_HOSTS)
    .at(-1);
  if (plan === undefined) throw new Error(`There is no plan "${PLAN_REASON}" on ${PLAN_HOSTS}.`);
  return plan;
}

/**
 * "The plan starts", in the simulated store. Its drain and its start move to now and run with the
 * step, the drain first, as the world runs what is due: the step ends with the plan running, however
 * soon Next comes. Ten minutes after it was made the plan has started on its own: there is nothing
 * left to do.
 */
export function startScenarioPlan(w: World): void {
  const plan = scenarioPlan(w);
  if (plan.state !== 'scheduled') return;
  startPlanNow(w, plan.id);
  advance(w, w.now);
}

/**
 * "The plan ends", in the simulated store: its nodes are probed, and those that pass come back once
 * the probe ends. Once its own end has come, the plan ends or has ended: there is nothing left to do.
 */
export function endScenarioPlan(w: World): void {
  const plan = scenarioPlan(w);
  if (plan.state === 'running' && !plan.returning) endPlanNow(w, plan.id);
}

// The plan's own steps run on world timers, as BBUI's worker runs them on a site, and its signed
// reason is the written record that brings its nodes back. The Director only moves its times, and
// only in the simulated store: in the lab the plan is BBUI's, which starts it at its time.
const planned: Scenario = {
  id: 'plan',
  title: `Planned maintenance on ${PLAN_HOSTS}`,
  desc: 'A plan takes four nodes out and brings them back on its own: drain, maintenance, probe, resume.',
  steps: [
    {
      label: `${PRESENTER} plans an Update on ${PLAN_HOSTS}, 10 minutes ahead, for 10 minutes`,
      view: '/operations?tab=planned',
      expect: {
        text: `The plan on ${PLAN_HOSTS} waits in BBUI's store, 10 minutes ahead: nothing changes on the nodes yet.`,
      },
      // It drains at its start.
      run: ({ w, store }) => {
        const startsAt = w.now + 10 * MINUTE;
        store.plan(
          {
            kind: 'update',
            hosts: expand(PLAN_HOSTS),
            reason: PLAN_REASON,
            drainAt: startsAt,
            startsAt,
            endsAt: startsAt + 10 * MINUTE,
            assignee: PRESENTER,
          },
          PRESENTER
        );
      },
    },
    {
      label: 'The plan starts',
      view: '/operations?stage=maintenance',
      expect: {
        text: `Nothing before the plan's time, 10 minutes after the first step: BBUI then drains ${PLAN_HOSTS} in Slurm and starts their maintenance in Supervision.`,
      },
      run: ({ store }) => store.planStarts(),
    },
    {
      label: 'The plan ends',
      view: '/operations?tab=journal',
      expect: {
        text: `BBUI ends the plan now if it runs, else at its time, 20 minutes after the first step: ${PLAN_HOSTS} probed, and those that pass come back.`,
      },
      run: ({ store }) => store.planEnds(),
    },
    {
      label: 'Back in production',
      view: '/operations?stage=back',
      expect: {
        text: `${PLAN_HOSTS} back in production once the plan has ended: out of maintenance and resumed in Slurm.`,
      },
    },
  ],
};

const MISSED_HOSTS = 'c[033-064]';
const MISSED_REASON = 'rack r02 firmware';

// The plan that BBUI misses is one of the demo's own, made two days before the run.
function missedPlan(w: World) {
  const plan = w.bbui.plans.find(
    (p) => p.reason === MISSED_REASON && fold(p.hosts) === MISSED_HOSTS
  );
  if (plan === undefined)
    throw new Error(`There is no plan "${MISSED_REASON}" on ${MISSED_HOSTS}.`);
  return plan;
}

// It acts on the simulated store alone. The lab leaves it out: the plans there are of a BBUI that
// nothing stops.
const missed: Scenario = {
  id: 'missed',
  title: 'Missed plan',
  desc: 'BBUI was stopped when a maintenance was due: the plan waits for a person, who starts it or cancels it.',
  steps: [
    {
      label: 'BBUI is back after a stop: a plan was due meanwhile',
      view: '/operations?tab=planned',
      expect: {
        text: `The plan on ${MISSED_HOSTS} did not start. Nothing has changed on its nodes.`,
      },
      // Due 80 minutes ago, for 4 hours, while BBUI was down.
      run: ({ w }) => {
        const { id, state } = missedPlan(w);
        if (state !== 'scheduled') {
          throw new Error(
            'Its plan has already been missed, started or cancelled. "Reset cluster" brings it back.'
          );
        }
        const dueAt = w.now - 80 * MINUTE;
        movePlan(w, id, dueAt, dueAt + 240 * MINUTE);
        missPlan(w, id, { from: dueAt - 5 * MINUTE, to: w.now });
      },
    },
    {
      label: `${PRESENTER} starts it now`,
      view: '/operations?stage=maintenance',
      expect: {
        text: `${MISSED_HOSTS} draining in Slurm and in maintenance in Supervision. The end stays as planned.`,
      },
      // The presenter may have started it from the page, or cancelled it.
      run: ({ w }) => {
        const plan = missedPlan(w);
        if (plan.state !== 'waiting') return;
        startPlan(w, plan.id, PRESENTER);
        advance(w, w.now);
      },
    },
  ],
};

export const SCENARIOS: readonly Scenario[] = [gpu, rack, planned, missed];
