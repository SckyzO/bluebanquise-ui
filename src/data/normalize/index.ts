// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import { DEFAULT_ALERT_RULES, type AlertRules } from '../hostOf';
import type { ReadState, SourceTile, Snapshot } from '../model';
import { fedState, hasHiddenError } from '../rules';
import { fromAmAlerts, fromPromAlerts, fromSilences } from './alerts';
import { fromAudit } from './audit';
import { fromBbuiBoard, fromBbuiHost, fromBbuiJournal, fromBbuiThread } from './bbui';
import { fromGpuNow, fromGpuRange } from './gpus';
import { fromPackJobs } from './jobs';
import { fromLoki } from './loki';
import { fromClusterMetrics, fromPromRange } from './metrics';
import { holds, type Part, type WireParts } from './parts';
import { fromSlurmrestd } from './slurmrestd';
import { fromSlurmHosts } from './slurmNodes';
import { fromSummaries, packTile, powerOf, slurmOf } from './summaries';
import {
  byNewest,
  fromSupervisionConfig,
  fromSupervisionEvents,
  fromSupervisionGroups,
  fromSupervisionHost,
} from './supervision';

export {
  fromBbuiBoard,
  fromBbuiHost,
  fromBbuiJournal,
  fromBbuiThread,
  fromGpuNow,
  fromGpuRange,
  fromPromRange,
  fromSupervisionConfig,
  fromSupervisionGroups,
  fromSupervisionHost,
};

/**
 * The seconds between two reads of each tool. A pack gives its refresh period in its summary, a
 * tool gives none.
 */
export type Refresh = Record<'alertmanager' | 'prometheus' | 'loki', number>;

/** The last answer of a read, normalized, or `missing` when it never answered. */
function read<T, R>({ data }: Part<T>, normalize: (data: T) => R, missing: NoInfer<R>): R {
  return data === null ? missing : normalize(data);
}

/**
 * The tile of a tool, from its reads: as old as the oldest that answered, and unknown when one
 * never answered or has a failure that holds. The failure is the one that began first.
 */
function toolTile(reads: Part<unknown>[], text: string, refresh: number): SourceTile {
  const answered = reads.flatMap((r) => r.at ?? []);
  const failures = reads.map((r) => r.failure).filter(holds);
  const [failure = null] = failures.sort((a, b) => a.since - b.since);
  return {
    state: failure === null && answered.length === reads.length ? 'ok' : 'unknown',
    text,
    version: null,
    asOf: answered.length === 0 ? 0 : Math.min(...answered),
    refresh,
    failure,
  };
}

const stateOf = ({ at, failure }: Part<unknown>): ReadState => ({ asOf: at, failure });

/**
 * Everything the screens read, from the last answer of every read, but the board: the source reads
 * it apart, behind its ETag (`fromBbuiBoard`), and keeps the same one while it does not change. A
 * read that never answered gives an empty list. A pack or a tool then has an unknown tile with no
 * age and no count. `reads` tells the silence of the six reads it holds from an answer with nothing
 * in it. Nothing here does so for the packs' lists of hosts and events, the audit and the series.
 * `rules` are the site's: which host an alert is about, and which alerts it leaves out.
 */
export function fromWire(
  parts: WireParts,
  now: number,
  refresh: Refresh,
  rules: AlertRules = DEFAULT_ALERT_RULES
): Omit<Snapshot, 'board'> {
  const { supervision, operation, slurm } = parts.summaries;
  const states = fromSummaries(parts.summaries, now);
  const slurmNodes = read(parts.slurmHosts, fromSlurmHosts, new Map());
  const probed = parts.supervisionHosts.data?.hosts ?? [];
  const latched = new Set(probed.filter((h) => h.latched).map((h) => h.host));
  const failed = new Map(probed.map((h) => [h.host, h.failed]));

  const inventory = parts.inventory.data;
  const hosts = (inventory ?? []).map((h) => {
    const packs = states.get(h.name) ?? {};
    const values = Object.values(packs);
    const fed = fedState(values);
    const slurmText = slurm.data?.hosts[h.name]?.text;
    return {
      name: h.name,
      group: h.group,
      rack: h.rack,
      hw: h.hw,
      os: h.os,
      packs,
      fed,
      hiddenError: hasHiddenError(fed, values, latched.has(h.name)),
      latched: latched.has(h.name),
      failed: failed.get(h.name) ?? [],
      power: powerOf(operation.data?.hosts[h.name]?.text),
      slurm: slurmText === undefined ? null : slurmOf(slurmText),
      slurmReason: slurmNodes.get(h.name)?.reason ?? '',
      slurmReasonAt: slurmNodes.get(h.name)?.reasonAt ?? null,
      partitions: slurmNodes.get(h.name)?.partitions ?? [],
    };
  });

  const known = inventory === null ? null : new Set(inventory.map((h) => h.name));
  const am = read(parts.alerts, (a) => fromAmAlerts(a, rules, known), []);
  const pending = read(parts.pending, (r) => fromPromAlerts(r, rules, known), []);
  const logs = read(parts.logs, fromLoki, []);
  // A tool that never answered has no count: zero would read as an answer.
  const count = (part: Part<unknown>, text: string) => (part.data === null ? '' : text);
  const firing = am.filter((a) => a.state === 'firing').length;
  return {
    now,
    hosts,
    sources: {
      supervision: packTile(supervision),
      operation: packTile(operation),
      slurm: packTile(slurm),
      alertmanager: toolTile(
        [parts.alerts, parts.silences],
        count(parts.alerts, `${firing} firing`),
        refresh.alertmanager
      ),
      prometheus: toolTile(
        [parts.pending],
        count(parts.pending, `${pending.length} pending`),
        refresh.prometheus
      ),
      loki: toolTile([parts.logs], count(parts.logs, `${logs.length} lines`), refresh.loki),
    },
    reads: {
      inventory: stateOf(parts.inventory),
      alerts: stateOf(parts.alerts),
      silences: stateOf(parts.silences),
      pending: stateOf(parts.pending),
      jobs: stateOf(parts.jobs),
      packJobs: stateOf(parts.packJobs),
    },
    alerts: [...am, ...pending],
    silences: read(parts.silences, fromSilences, []),
    logs,
    jobs: read(parts.jobs, fromSlurmrestd, { running: [], pending: [] }),
    events: [
      ...read(parts.supervisionEvents, fromSupervisionEvents, []),
      ...read(parts.audit, fromAudit, []),
    ].sort(byNewest),
    actions: read(parts.packJobs, fromPackJobs, []),
    metrics: fromClusterMetrics(parts.metrics),
    // Client-side: the feed adds them (data/feed.ts).
    notifications: [],
  };
}
