// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import type { Alert, LogLine, SlurmJob } from './model';
import { isStale } from './rules';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PackState,
  PromAlertsResponse,
  SlurmrestdJobs,
  SummaryV1,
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

/**
 * Every line of every stream, oldest first. The id is the stream, the time and the text: Loki
 * keeps one entry per time and text in a stream, so it is unique, and it does not depend on the
 * order of the answer.
 */
export function fromLoki(r: LokiQueryResponse): LogLine[] {
  const entries: { ns: bigint; line: LogLine }[] = [];
  for (const { stream, values } of r.data.result) {
    const key = Object.keys(stream)
      .sort()
      .map((label) => `${label}=${stream[label]}`)
      .join(',');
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
