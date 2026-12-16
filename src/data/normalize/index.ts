// Wire formats → domain model: the core of the phase-2 adapters. Wire times (seconds, ISO 8601,
// nanoseconds) become milliseconds here.
import type { InventoryHost, SourceTile, Snapshot } from '../model';
import { fedState, hasHiddenError } from '../rules';
import type { WireBundle } from '../wire';
import { fromAmAlerts, fromPromAlerts, fromSilences } from './alerts';
import { fromAudit } from './audit';
import { fromBbuiBoard, fromBbuiHost, fromBbuiJournal } from './bbui';
import { fromPackJobs } from './jobs';
import { fromLoki } from './loki';
import { fromClusterMetrics, fromPromRange } from './metrics';
import { fromSlurmrestd } from './slurmrestd';
import { fromSlurmHosts } from './slurmNodes';
import { fromSummaries, packTile, powerOf, slurmOf } from './summaries';
import { byNewest, fromSupervisionEvents, fromSupervisionHost } from './supervision';

export { fromBbuiHost, fromBbuiJournal, fromPromRange, fromSupervisionHost };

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
  const slurmNodes = fromSlurmHosts(wire.slurmHosts);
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
      hw: h.hw,
      os: h.os,
      packs,
      fed,
      hiddenError: hasHiddenError(fed, values, latched.has(h.name)),
      latched: latched.has(h.name),
      power: powerOf(operation?.hosts[h.name]?.text),
      slurm: slurmText === undefined ? null : slurmOf(slurmText),
      slurmReason: slurmNodes.get(h.name)?.reason ?? '',
      slurmReasonAt: slurmNodes.get(h.name)?.reasonAt ?? null,
      partitions: slurmNodes.get(h.name)?.partitions ?? [],
    };
  });

  const am = fromAmAlerts(wire.alerts);
  const pending = fromPromAlerts(wire.pending);
  const logs = fromLoki(wire.logs);
  const tool = (text: string): SourceTile => ({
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
    silences: fromSilences(wire.silences),
    logs,
    jobs: fromSlurmrestd(wire.jobs),
    events: [...fromSupervisionEvents(wire.supervisionEvents), ...fromAudit(wire.audit)].sort(
      byNewest
    ),
    actions: fromPackJobs(wire.packJobs),
    metrics: fromClusterMetrics(wire.metrics),
    board: fromBbuiBoard(wire.board),
    // Client-side: the feed adds them (data/feed.ts).
    notifications: [],
  };
}
