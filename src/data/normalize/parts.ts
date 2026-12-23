// One part per read of a source: its last answer, the time of that answer, and the failure since.
// The reads of a site answer, fail and come late each on their own.
import type { InventoryHost } from '../model';
import type { ClusterMetricsWire, SummaryV1, WireBundle } from '../wire';

export type FailureKind =
  /** No connection, a 5xx, a timeout. */
  | 'down'
  /** 400 or 422: the question is wrong, not the tool. */
  | 'rejected'
  /** 403. */
  | 'refused'
  /** 401. */
  | 'signed-out'
  /** 404. */
  | 'absent'
  /** Not JSON, or not the shape expected. */
  | 'unreadable';

export type ReadFailure = {
  kind: FailureKind;
  message: string;
  /** The first of the failures in a row, in ms, and how many. */
  since: number;
  count: number;
};

/**
 * `data` is the last answer and `at` its time in ms, both null until the first one. `failure` is
 * null when the last read answered: a read that fails keeps the data and the time it had.
 */
export type Part<T> = { data: T | null; at: number | null; failure: ReadFailure | null };

export type PackId = 'supervision' | 'operation' | 'slurm';

/** What `fromWire` reads. The summaries are one read per pack, the cluster series one per query. */
export type WireParts = Omit<
  { [K in keyof WireBundle]: Part<WireBundle[K]> },
  'summaries' | 'metrics'
> & {
  summaries: Record<PackId, Part<SummaryV1>>;
  metrics: { [K in keyof ClusterMetricsWire]: Part<ClusterMetricsWire[K]> };
  inventory: Part<readonly InventoryHost[]>;
};

/** A read with no answer yet. */
export const NO_PART: Part<never> = { data: null, at: null, failure: null };

/** A bundle that has everything, read at `now`: what the simulator gives. */
export function partsOf(
  wire: WireBundle,
  inventory: readonly InventoryHost[],
  now: number
): WireParts {
  const part = <T>(data: T): Part<T> => ({ data, at: now, failure: null });
  const summary = (pack: PackId): Part<SummaryV1> => {
    const found = wire.summaries.find((s) => s.pack === pack);
    return found === undefined ? NO_PART : part(found);
  };
  return {
    inventory: part(inventory),
    summaries: {
      supervision: summary('supervision'),
      operation: summary('operation'),
      slurm: summary('slurm'),
    },
    supervisionHosts: part(wire.supervisionHosts),
    slurmHosts: part(wire.slurmHosts),
    alerts: part(wire.alerts),
    silences: part(wire.silences),
    pending: part(wire.pending),
    logs: part(wire.logs),
    metrics: {
      cpuAllocRatio: part(wire.metrics.cpuAllocRatio),
      gpuAllocRatio: part(wire.metrics.gpuAllocRatio),
    },
    audit: part(wire.audit),
    supervisionEvents: part(wire.supervisionEvents),
    packJobs: part(wire.packJobs),
    jobs: part(wire.jobs),
  };
}
