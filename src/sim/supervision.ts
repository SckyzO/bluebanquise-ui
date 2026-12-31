// Supervision: the probe loop, the Error events it latches, on_fail, maintenance, and the actions of
// its API (acknowledge, maintenance, probe). Behaviour of bluebanquise-supervision-probe and
// lib/common.py of the pack.
import { required } from '../data/inventoryFacts';
import { fold } from '../data/nodeset';
import type { PackState } from '../data/wire';
import { validateReason } from '../data/validate';
import { xidLine } from './gpus';
import type { SimProbe } from './checks';
import { audit, startJob } from './jobs';
import { gpuSample } from './metrics';
import { powered } from './power';
import { demoValues } from './promEval';
import { after, host, pushEvent, type SimHost, type World } from './world';

// The pack API limit for a reason.
const MAX_TEXT = 1000;
// The time between the first Error and the on_fail command (the simulation of the worker).
const ON_FAIL_DELAY = 1600;
/** The temperature above which ssh_check_gpu_nvidia fails when it has no argument, in °C. */
export const GPU_MAX = 85;
export const SSH_FAILED = 'SSH connection to the host failed';

/**
 * The state of a host in the pack (lib/common.py host_summary): maintenance wins, then an error
 * (failed or latched), then never probed. A pass that could check nothing says nothing either.
 */
export function supervisionState(h: SimHost): PackState {
  if (h.sup.maintenance !== null) return 'maintenance';
  if (h.sup.latched || Object.keys(h.sup.failed).length > 0) return 'error';
  const notChecked = Object.keys(h.sup.notChecked).length;
  const nothingChecked = notChecked > 0 && notChecked === h.checks.probes.length;
  return h.sup.probed && !nothingChecked ? 'ok' : 'unknown';
}

// ─── The probe pass ──────────────────────────────────────────────────────────────

// The output of ssh_check_gpu_nvidia when the kernel log of `h` holds an Xid; null when it does not.
// The log is new while the host boots; once it is up, the kernel reports a GPU still lost again.
function xidErrors(h: SimHost, now: number): string | null {
  const lines = h.xid.flatMap((xid, g) => (xid === 0 ? [] : [xidLine(g, xid)]));
  return lines.length === 0 || now < h.upAt
    ? null
    : ['Xid GPU errors detected in dmesg', ...lines].join('\n');
}

// The output of ssh_check_gpu_nvidia when a GPU of `h` is above `max`, its argument, in °C; null when
// none is. In whole degrees, as nvidia-smi writes them; a GPU with no reading (the host boots)
// is not above. The pack's script compares its first GPU only: here each GPU counts, and is named.
function hotGpus(w: World, h: SimHost, max: number, now: number): string | null {
  const i = w.metrics.index.get(h.inv.name)!;
  const hot: string[] = [];
  for (let g = 0; g < h.group.gpus; g++) {
    const temperature = Math.round(gpuSample(h, i, g, now).temperature);
    if (temperature > max) hot.push(`GPU ${g}: ${temperature}C`);
  }
  return hot.length === 0
    ? null
    : `GPU temperature too high (${hot.join(', ')}, threshold ${max}C)`;
}

/** What a probe finds that does not pass, with its output. */
type Finding = ['failed' | 'notChecked', string];

// What check_prometheus finds on `h`, null when it passes. A value it cannot have is no failure.
function askPrometheus(
  w: World,
  h: SimHost,
  { query, side, threshold }: NonNullable<SimProbe['onQuery']>,
  now: number
): Finding | null {
  if (w.prometheusDownAt !== null) {
    return ['notChecked', 'Prometheus did not answer (http://mg1:9090, timeout after 10 s)'];
  }
  const { name } = h.inv;
  const values = demoValues(w, query, now, [h]).get(name);
  if (values === undefined) return ['notChecked', `No value for ${name} in Prometheus`];
  const isAbove = side === 'above';
  const furthest = isAbove ? Math.max(...values) : Math.min(...values);
  if (isAbove ? furthest <= threshold : furthest >= threshold) return null;
  const found = Math.round(furthest * 10) / 10;
  return ['failed', `Value too ${isAbove ? 'high' : 'low'} (${found}, threshold ${threshold})`];
}

/**
 * What `probe` finds on `h`, with its own arguments; null when it passes. The SSH gate fails when the
 * host has no power (`powered`: off, or lost with its rack), and every via-SSH probe, the drift check
 * included, behind it; check_bmc fails when the BMC does not answer; then the faults of the host.
 * ssh_check_gpu_nvidia fails on an Xid, and stops there, or on a GPU too hot, which its script reads
 * after. A host that boots passes the gate: otherwise a probe during a reset outside maintenance
 * would latch an error and drain the node, and the rack scenario's probe right after its power
 * returns would fail, leaving the rack in error after its acknowledge. A probe on a query runs on the
 * management host, whatever the gate says.
 */
export function findingOf(w: World, h: SimHost, probe: SimProbe, now: number): Finding | null {
  const { name } = h.inv;
  const { id } = probe;
  if (probe.onQuery !== undefined) return askPrometheus(w, h, probe.onQuery, now);
  if (!powered(h)) {
    if (id === 'ssh') return ['failed', SSH_FAILED];
    if (probe.viaSsh) return ['failed', `Skipped: ${SSH_FAILED}`];
  }
  if (id === 'check_bmc' && h.power.state === 'bmc') {
    const address = required(h.inv.bmcIp, `the BMC address of ${name}`);
    return ['failed', `Redfish: no answer from ${name}-bmc (${address}) after 10 s`];
  }
  if (h.faults[id] !== undefined) return ['failed', h.faults[id]];
  if (id === 'ssh_check_gpu_nvidia') {
    const output =
      xidErrors(h, now) ??
      hotGpus(w, h, Number(probe.args.split(' ').find(Boolean) ?? GPU_MAX), now);
    if (output !== null) return ['failed', output];
  }
  return null;
}

// What fails in a pass and what could not be checked, in the order of the pack's "Failed: …" text:
// the SSH gate, the probes by id, then the drift check.
function results(
  w: World,
  h: SimHost,
  now: number
): Record<'failed' | 'notChecked', Record<string, string>> {
  const { probes } = h.checks;
  const isProbe = ({ id }: SimProbe) => id !== 'ssh' && id !== 'drift';
  const ordered = [
    ...probes.filter(({ id }) => id === 'ssh'),
    ...probes.filter(isProbe).sort((a, b) => (a.id < b.id ? -1 : 1)),
    ...probes.filter(({ id }) => id === 'drift'),
  ];
  const found = { failed: {}, notChecked: {} } as ReturnType<typeof results>;
  for (const probe of ordered) {
    const finding = findingOf(w, h, probe, now);
    if (finding !== null) found[finding[0]][probe.id] = finding[1];
  }
  return found;
}

// on_fail of a Slurm node: drain it with the failed probes as the reason, as the pack's command
// does (scontrol overwrites the reason of a node already drained; the node takes no new job, and
// the ones it runs go on until they end), and write its Action event. A node that went into
// maintenance since the error is left alone.
function runOnFail(w: World, h: SimHost, probes: string[]): void {
  if (h.slurm === null || h.sup.maintenance !== null) return;
  const reason = `supervision: ${probes.join(',')}`;
  Object.assign(h.slurm, { drain: true, reason, reasonAt: w.now });
  pushEvent(w, {
    ts: w.now,
    host: h.inv.name,
    src: 'supervision',
    kind: 'Action',
    text: 'on_fail exited with code 0',
    user: 'supervision',
  });
}

// What the probes that a new pass could not check found when they last were: in the pass before it,
// or, for one that this pass could not check either, what it had kept.
function lastChecked(
  { sup }: SimHost,
  notChecked: Record<string, string>
): SimHost['sup']['lastChecked'] {
  if (!sup.probed) return {};
  const kept: SimHost['sup']['lastChecked'] = {};
  for (const id of Object.keys(notChecked)) {
    if (!(id in sup.notChecked)) kept[id] = { error: id in sup.failed, at: sup.last };
    else if (sup.lastChecked[id] !== undefined) kept[id] = sup.lastChecked[id];
  }
  return kept;
}

/** Runs `run` in `ms` of world time; the world's own scheduler unless a scenario step owns it. */
export type Defer = (ms: number, run: (w: World) => void) => void;

/**
 * Probes a host at `now`; true when no probe failed. One that could not check is no failure: it
 * writes no event, leaves an error as it was, and keeps what its last check found. A failure on a
 * host in maintenance changes nothing but the probe results. Otherwise a failure writes an Error
 * event, only when the error is not latched yet: it stays latched, whatever the next passes say,
 * until someone acknowledges it.
 * The on_fail it starts is a world timer, or `defer`'s when a scenario step owns the effect.
 */
export function probePass(
  w: World,
  h: SimHost,
  now: number,
  defer: Defer = (ms, run) => after(w, ms, run)
): boolean {
  const { failed, notChecked } = results(w, h, now);
  const probes = Object.keys(failed);
  h.sup.lastChecked = lastChecked(h, notChecked);
  h.sup.failed = failed;
  h.sup.notChecked = notChecked;
  h.sup.last = now;
  h.sup.probed = true;
  if (probes.length > 0 && !h.sup.latched && h.sup.maintenance === null) {
    h.sup.latched = true;
    pushEvent(w, {
      ts: now,
      host: h.inv.name,
      src: 'supervision',
      kind: 'Error',
      text: `Failed: ${probes.join(', ')}`,
      user: 'supervision',
    });
    if (h.slurm !== null && h.checks.merged.actions.on_fail !== undefined) {
      defer(ON_FAIL_DELAY, (world) => runOnFail(world, h, probes));
    }
  }
  return probes.length === 0;
}

/**
 * The probe loop, a step of the tick: every host that was probed once and is not in maintenance
 * is probed again `refresh` seconds after its last pass.
 */
export function probeLoop(w: World, now: number): void {
  const period = w.packs.supervision.refresh * 1000;
  for (const h of w.hosts) {
    if (h.sup.maintenance === null && h.sup.probed && h.sup.last + period <= now) {
      probePass(w, h, now);
    }
  }
}

// ─── Actions ─────────────────────────────────────────────────────────────────────

// The hosts and the user of an action, checked before anything changes; the reason when the action
// has one, as the pack checks it: trimmed, one line, 1000 characters.
function checked(w: World, hosts: string[], user: string, text?: string): string[] {
  if (user.trim() === '') throw new Error('An action needs a user.');
  if (hosts.length === 0) throw new Error('An action needs a host.');
  for (const name of hosts) host(w, name);
  if (text !== undefined) {
    const error = validateReason(text, MAX_TEXT);
    if (error !== null) throw new Error(error);
  }
  return [...new Set(hosts)];
}

interface Write {
  /** Name of the job, and of the AUDIT action with a dot for the space. */
  action: string;
  text: string;
  /** What the pack answers when the action is done on every host. */
  done: string;
  /** Does it on one host: the result, and the event it writes when it is done. */
  apply: (h: SimHost) => { ok: boolean; detail: string };
}

// A write action of the Supervision API: done at once on every host, as a finished job, with its
// AUDIT line. The host the pack refuses fails its result, and the job.
function write(w: World, hosts: string[], user: string, a: Write) {
  const job = startJob(w, {
    pack: 'supervision',
    action: a.action,
    hosts,
    by: user,
    reason: a.text,
    stepMs: 0,
    parallel: hosts.length,
    perHost: a.apply,
  });
  const refused = [
    ...new Set(
      Object.values(job.results)
        .filter((r) => !r.ok)
        .map((r) => r.detail)
    ),
  ];
  audit(w, {
    user,
    pack: 'supervision',
    action: a.action.replace(' ', '.'),
    hosts,
    result: job.state === 'success' ? 'ok' : 'failed',
    message: `${refused.length === 0 ? a.done : refused.join('; ')} (${a.text})`,
  });
  return job;
}

const event = (
  w: World,
  h: SimHost,
  kind: 'Acknowledge' | 'MaintenanceStart' | 'MaintenanceEnd',
  text: string,
  user: string
) => pushEvent(w, { ts: w.now, host: h.inv.name, src: 'supervision', kind, text, user });

/** Acknowledges the latched errors of `hosts`; a host with none is refused. */
export function ack(w: World, hosts: string[], reason: string, user: string) {
  const list = checked(w, hosts, user, reason);
  const text = reason.trim();
  return write(w, list, user, {
    action: 'acknowledge',
    text,
    done: `${fold(list)} acknowledged`,
    apply: (h) => {
      if (!h.sup.latched) {
        return { ok: false, detail: `${h.inv.name} is not in error, nothing to acknowledge` };
      }
      h.sup.latched = false;
      event(w, h, 'Acknowledge', text, user);
      return { ok: true, detail: 'acknowledged' };
    },
  });
}

/** Puts `hosts` in maintenance; a host already in maintenance is refused. */
export function maintStart(w: World, hosts: string[], reason: string, user: string) {
  const list = checked(w, hosts, user, reason);
  const text = reason.trim();
  return write(w, list, user, {
    action: 'maintenance start',
    text,
    done: `${fold(list)} is now in maintenance`,
    apply: (h) => {
      const current = h.sup.maintenance;
      if (current !== null) {
        // As now() of the pack writes it, to the second with the offset: the simulated server runs
        // in UTC.
        const since = `${new Date(current.since).toISOString().slice(0, 19)}+00:00`;
        return {
          ok: false,
          detail: `${h.inv.name} is already in maintenance (since ${since}, by ${current.by})`,
        };
      }
      h.sup.maintenance = { since: w.now, by: user, reason: text };
      event(w, h, 'MaintenanceStart', text, user);
      return { ok: true, detail: 'in maintenance' };
    },
  });
}

/** Takes `hosts` out of maintenance; a host not in maintenance is refused. */
export function maintStop(w: World, hosts: string[], reason: string, user: string) {
  const list = checked(w, hosts, user, reason);
  const text = reason.trim();
  return write(w, list, user, {
    action: 'maintenance stop',
    text,
    done: `${fold(list)} is no longer in maintenance`,
    apply: (h) => {
      if (h.sup.maintenance === null) {
        return { ok: false, detail: `${h.inv.name} is not in maintenance` };
      }
      h.sup.maintenance = null;
      event(w, h, 'MaintenanceEnd', text, user);
      return { ok: true, detail: 'out of maintenance' };
    },
  });
}

// What the job of a probe says of a host.
function probeDetail(h: SimHost): string {
  const failed = Object.keys(h.sup.failed);
  if (failed.length > 0) return `failed: ${failed.join(', ')}`;
  const notChecked = Object.keys(h.sup.notChecked).length;
  if (notChecked === 0) return 'every probe passed';
  const all = h.checks.probes.length;
  return `${all - notChecked} of ${all} passed, ${notChecked} not checked`;
}

/**
 * Probes `hosts` now, as a job: one host takes 2.6 s, a set is probed 4 hosts at a time, a batch
 * every 90 ms. It runs on a host in maintenance too, but never writes an event nor runs on_fail.
 */
export function probe(w: World, hosts: string[], user: string) {
  const list = checked(w, hosts, user);
  const job = startJob(w, {
    pack: 'supervision',
    action: 'probe',
    hosts: list,
    by: user,
    stepMs: list.length > 1 ? 90 : 2600,
    parallel: list.length > 1 ? 4 : 1,
    perHost: (h) => {
      const ok = probePass(w, h, w.now);
      return { ok, detail: probeDetail(h) };
    },
  });
  audit(w, {
    user,
    pack: 'supervision',
    action: 'probe',
    hosts: list,
    result: 'ok',
    message: `Probe requested, job ${job.id}`,
  });
  return job;
}
