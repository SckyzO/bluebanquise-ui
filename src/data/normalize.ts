// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import type {
  ActionJob,
  Alert,
  ClusterEvent,
  InventoryHost,
  LogLine,
  PowerState,
  SlurmJob,
  SlurmState,
  Snapshot,
} from './model';
import { expand, NodesetError } from './nodeset';
import { fedState, hasHiddenError, isStale } from './rules';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PackJobs,
  PackState,
  PromAlertsResponse,
  SlurmrestdJobs,
  SummaryV1,
  SupervisionEvents,
  WireBundle,
} from './wire';

/**
 * The state of every host in every pack, keyed by host then by pack name. Data older than 3 ×
 * the refresh period of its pack is unknown; a host a pack does not list has no key for it.
 */
export function fromSummaries(
  sums: SummaryV1[],
  now: number
): Map<string, Record<string, PackState>> {
  const states = new Map<string, Record<string, PackState>>();
  for (const summary of sums) {
    for (const [name, host] of Object.entries(summary.hosts)) {
      let packs = states.get(name);
      if (packs === undefined) {
        packs = {};
        states.set(name, packs);
      }
      packs[summary.pack] = isStale(host.as_of * 1000, summary.refresh, now)
        ? 'unknown'
        : host.state;
    }
  }
  return states;
}

const SEVERITIES: readonly Alert['severity'][] = ['critical', 'warning', 'info'];

// The fields read from labels and annotations, the same in Alertmanager and Prometheus. A missing
// or unknown `severity` label reads as warning, so such an alert is never shown as info.
function alertFields(labels: Record<string, string>, annotations: Record<string, string>) {
  return {
    name: labels.alertname,
    severity: SEVERITIES.find((s) => s === labels.severity) ?? 'warning',
    host: labels.host ?? null,
    ...(labels.rack !== undefined && { rack: labels.rack }),
    summary: annotations.summary ?? '',
  };
}

// Alertmanager never holds a pending alert: `unprocessed` is a firing alert not through the
// pipeline yet. `suppressed` is a silence, an inhibition, or a mute time interval (read as a
// silence: both are set by people, an inhibition by a rule).
function amState({ state, silencedBy, inhibitedBy }: AmAlertV2['status']): Alert['state'] {
  if (state !== 'suppressed') return 'firing';
  if (silencedBy.length > 0) return 'silenced';
  if (inhibitedBy.length > 0) return 'inhibited';
  return 'silenced';
}

/** Alerts of `GET /api/v2/alerts`: firing, silenced or inhibited. */
export function fromAmAlerts(a: AmAlertV2[]): Alert[] {
  return a.map((alert) => ({
    fp: alert.fingerprint,
    ...alertFields(alert.labels, alert.annotations),
    since: Date.parse(alert.startsAt),
    state: amState(alert.status),
  }));
}

/**
 * The pending alerts of `GET /api/v1/alerts`; firing ones come from Alertmanager. A pending alert
 * has no Alertmanager fingerprint yet: its id is its sorted label set.
 */
export function fromPromAlerts(r: PromAlertsResponse): Alert[] {
  return r.data.alerts
    .filter((alert) => alert.state === 'pending')
    .map((alert) => ({
      fp: Object.keys(alert.labels)
        .sort()
        .map((label) => `${label}=${alert.labels[label]}`)
        .join(','),
      ...alertFields(alert.labels, alert.annotations),
      since: Date.parse(alert.activeAt),
      state: 'pending',
    }));
}

const streamKey = (stream: Record<string, string>) =>
  Object.keys(stream)
    .sort()
    .map((label) => `${label}=${stream[label]}`)
    .join(',');

/**
 * Every line of every stream, oldest first. The id is the stream, the time and the text: Loki
 * keeps one entry per time and text in a stream, so it is unique, and it does not depend on the
 * order of the answer.
 */
export function fromLoki(r: LokiQueryResponse): LogLine[] {
  const entries: { ns: bigint; line: LogLine }[] = [];
  for (const { stream, values } of r.data.result) {
    const key = streamKey(stream);
    for (const [ns, text] of values) {
      const nanoseconds = BigInt(ns);
      entries.push({
        ns: nanoseconds,
        line: {
          id: `${key}|${ns}|${text}`,
          ts: Number(nanoseconds / 1_000_000n),
          host: stream.host ?? null,
          unit: stream.unit ?? null,
          level: stream.level ?? null,
          text,
        },
      });
    }
  }
  entries.sort((x, y) => {
    if (x.ns !== y.ns) return x.ns < y.ns ? -1 : 1;
    return x.line.id < y.line.id ? -1 : x.line.id > y.line.id ? 1 : 0;
  });
  return entries.map((entry) => entry.line);
}

type SlurmNoVal = SlurmrestdJobs['jobs'][number]['cpus'];

function count(v: SlurmNoVal): number | null {
  return v.set && !v.infinite && v.number !== undefined ? v.number : null;
}

// Slurm gives 0 for a time it does not know yet (the start of a pending job).
function time(v: SlurmNoVal): number | null {
  const seconds = count(v);
  return seconds ? seconds * 1000 : null;
}

/** Running and pending jobs, in the order slurmrestd gives them; every other job is left out. */
export function fromSlurmrestd(j: SlurmrestdJobs): { running: SlurmJob[]; pending: SlurmJob[] } {
  const running: SlurmJob[] = [];
  const pending: SlurmJob[] = [];
  for (const job of j.jobs) {
    const list = job.job_state.includes('RUNNING')
      ? running
      : job.job_state.includes('PENDING')
        ? pending
        : null;
    if (list === null) continue;
    list.push({
      id: job.job_id,
      name: job.name,
      user: job.user_name,
      account: job.account,
      partition: job.partition,
      nodes: job.nodes,
      cpus: count(job.cpus),
      start: time(job.start_time),
      submit: time(job.submit_time),
      reason: job.state_reason,
    });
  }
  return { running, pending };
}

// Operation gives the power state as the text of a host: "on", "off", "BMC error: <why>", or
// "power state not read yet" (bluebanquise_operation, lib/common.py host_power).
function powerOf(text: string | undefined): PowerState {
  if (text === 'on' || text === 'off') return text;
  if (text?.startsWith('BMC error') === true) return 'bmc';
  return 'unknown';
}

// Slurm gives the state of a node first in its text, its flags right after it: "mixed",
// "drained: [jdoe] DIMM swap", "down* (not responding): …" (bluebanquise_slurm, lib/common.py
// node_state, whose error and maintenance states are these).
const SLURM_ERROR = ['down', 'fail', 'failing', 'inval', 'invalid', 'error'];
const SLURM_MAINTENANCE = ['drain', 'drained', 'draining'];

function slurmOf(text: string): SlurmState {
  const state = text.split(/[:\s]/, 1)[0];
  const base = state.replace(/[*~#%$@^!-]+$/, '').split('+')[0];
  if (state.endsWith('*') || SLURM_ERROR.includes(base)) return 'down';
  if (SLURM_MAINTENANCE.includes(base)) return 'drain';
  if (base === 'mixed') return 'mix';
  if (base === 'allocated' || base === 'completing') return 'alloc';
  // idle, and the states that take no CPU (reserved, planned, unknown…): the Slurm pack state
  // of the host still says what Slurm said.
  return 'idle';
}

type Tile = Snapshot['sources'][keyof Snapshot['sources']];

function packTile(summary: SummaryV1 | undefined): Tile {
  // A pack that did not answer: grey, and old at once.
  if (summary === undefined) {
    return { state: 'unknown', text: 'no answer', version: null, asOf: 0, refresh: 0 };
  }
  return {
    state: summary.cluster.state,
    text: summary.cluster.text,
    version: summary.version,
    asOf: summary.as_of * 1000,
    refresh: summary.refresh,
  };
}

// ─── Events and action jobs ──────────────────────────────────────────────────────

const byNewest = (a: { ts: number }, b: { ts: number }) => b.ts - a.ts;

/**
 * The events of every host, newest first. The id is the host and the number of the event, unique
 * in Supervision. A user event has `by`; the probe daemon's Error and Action events have none.
 */
export function fromSupervisionEvents(byHost: Record<string, SupervisionEvents>): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const [host, { events }] of Object.entries(byHost)) {
    for (const e of events) {
      list.push({
        id: `supervision/${host}/${e.number}`,
        ts: Date.parse(e.time),
        host,
        src: 'supervision',
        kind: e.kind,
        text: e.message,
        user: e.by ?? 'supervision',
      });
    }
  }
  return list.sort(byNewest);
}

/** The jobs of every pack, newest first. */
export function fromPackJobs(jobs: PackJobs): ActionJob[] {
  const list: ActionJob[] = [];
  for (const pack of ['supervision', 'operation', 'slurm'] as const) {
    for (const j of jobs[pack]) {
      const results = { ...j.results };
      list.push({
        id: j.job,
        pack,
        action: j.action,
        hosts: expand(j.hosts ?? j.host ?? ''),
        by: j.by,
        reason: j.reason ?? '',
        state: j.state,
        started: j.started * 1000,
        ended: j.ended === null ? null : j.ended * 1000,
        done: Object.keys(results).length,
        results,
      });
    }
  }
  return list.sort((a, b) => b.started - a.started);
}

// A value quoted as JSON (webui_auth.audit): quotes and backslashes are escaped inside.
const QUOTED = String.raw`("(?:[^"\\]|\\.)*")`;
const AUDIT_LINE = new RegExp(
  `^AUDIT user=${QUOTED} pack=${QUOTED} action=${QUOTED} hosts=${QUOTED} result=${QUOTED} job=${QUOTED} message=${QUOTED}$`
);
const AUDIT_PACKS: readonly string[] = ['supervision', 'operation', 'slurm'];

// The fields of an AUDIT line, or null for a line that is not one (cut at 8000 characters, another
// format, a value that is not valid JSON).
function parseAudit(line: string) {
  const match = AUDIT_LINE.exec(line);
  if (match === null) return null;
  let fields: string[];
  try {
    fields = match.slice(1).map((quoted) => JSON.parse(quoted) as string);
  } catch (e) {
    if (e instanceof SyntaxError) return null;
    throw e;
  }
  const [user, pack, action, hosts, result, , message] = fields;
  return AUDIT_PACKS.includes(pack) ? { user, pack, action, hosts, result, message } : null;
}

/**
 * The AUDIT lines of the pack APIs, as events, newest first. A line that is not a valid AUDIT line
 * is skipped. The event is on a host when the action was on one host. The id is the stream, the
 * time and the line, as for `fromLoki`.
 */
export function fromAudit(r: LokiQueryResponse): ClusterEvent[] {
  const list: ClusterEvent[] = [];
  for (const { stream, values } of r.data.result) {
    const key = streamKey(stream);
    for (const [ns, text] of values) {
      const audit = /^\d+$/.test(ns) ? parseAudit(text) : null;
      if (audit === null) continue;
      let hosts: string[] = [];
      try {
        hosts = expand(audit.hosts);
      } catch (e) {
        // `hosts` of a refused request is not always a node set: the event has no host then.
        if (!(e instanceof NodesetError)) throw e;
      }
      list.push({
        id: `audit/${key}|${ns}|${text}`,
        ts: Number(BigInt(ns) / 1_000_000n),
        host: hosts.length === 1 ? hosts[0] : null,
        src: audit.pack as ClusterEvent['src'],
        kind: 'AUDIT',
        text: `${audit.action}${audit.result === 'ok' ? '' : ` ${audit.result}`}: ${audit.message}`,
        user: audit.user,
      });
    }
  }
  return list.sort(byNewest);
}

/**
 * Everything the screens read, from one read of every source.
 * `inventory` gives the hosts, their group and rack; `poll` is the seconds between two reads of
 * Alertmanager, Prometheus and Loki, which give no refresh period of their own.
 */
export function fromWire(
  wire: WireBundle,
  inventory: readonly InventoryHost[],
  now: number,
  poll: number
): Snapshot {
  const states = fromSummaries(wire.summaries, now);
  const summary = (pack: string) => wire.summaries.find((s) => s.pack === pack);
  const operation = summary('operation');
  const slurm = summary('slurm');
  const latched = new Set(wire.supervisionHosts.hosts.filter((h) => h.latched).map((h) => h.host));

  const hosts = inventory.map((h) => {
    const packs = states.get(h.name) ?? {};
    const values = Object.values(packs);
    const fed = fedState(values);
    const slurmText = slurm?.hosts[h.name]?.text;
    return {
      name: h.name,
      group: h.group,
      rack: h.rack,
      packs,
      fed,
      hiddenError: hasHiddenError(fed, values, latched.has(h.name)),
      latched: latched.has(h.name),
      power: powerOf(operation?.hosts[h.name]?.text),
      slurm: slurmText === undefined ? null : slurmOf(slurmText),
    };
  });

  const am = fromAmAlerts(wire.alerts);
  const pending = fromPromAlerts(wire.pending);
  const logs = fromLoki(wire.logs);
  const tool = (text: string): Tile => ({
    state: 'ok',
    text,
    version: null,
    asOf: now,
    refresh: poll,
  });
  return {
    now,
    hosts,
    sources: {
      supervision: packTile(summary('supervision')),
      operation: packTile(operation),
      slurm: packTile(slurm),
      alertmanager: tool(`${am.filter((a) => a.state === 'firing').length} firing`),
      prometheus: tool(`${pending.length} pending`),
      loki: tool(`${logs.length} lines`),
    },
    alerts: [...am, ...pending],
    logs,
    jobs: fromSlurmrestd(wire.jobs),
    events: [...fromSupervisionEvents(wire.supervisionEvents), ...fromAudit(wire.audit)].sort(
      byNewest
    ),
    actions: fromPackJobs(wire.packJobs),
  };
}
