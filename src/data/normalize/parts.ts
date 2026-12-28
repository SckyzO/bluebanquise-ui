// One part per read of a source: its last answer, the time of that answer, and the failure since.
// The reads of a site answer, fail and come late each on their own.
import type { FailureKind, InventoryHost, PackId, ReadFailure, ReadState } from '../model';
import type { LokiQueryResponse, PackJob, SummaryV1, WireBundle } from '../wire';

/**
 * `data` is the last answer and `at` its time in ms, both null until the first one. `failure` is
 * null when the last read answered: a read that fails keeps the data and the time it had. A pack's
 * lone 404 after an answer leaves all three as they were (`confirmAbsent`, live/poller.ts).
 */
export type Part<T> =
  | { data: T; at: number; failure: ReadFailure | null }
  | { data: null; at: null; failure: ReadFailure | null };

/** The part without its data. */
export const stateOf = ({ at, failure }: Part<unknown>): ReadState => ({ asOf: at, failure });

/** No answer, or one that makes no sense. The other kinds are answers: the tool is there. */
export const isSilence = (kind: FailureKind) => kind === 'down' || kind === 'unreadable';

/**
 * Whether a failure counts. One read that gets no answer, or one that makes no sense, may be an
 * accident: `down` and `unreadable` count from the second in a row, the other kinds at once. A
 * failure after which the source is left alone for long has a count of two from the start.
 */
export function holds(failure: ReadFailure | null): failure is ReadFailure {
  if (failure === null) return false;
  return failure.count > 1 || !isSilence(failure.kind);
}

/** The failure to show of these reads: of those that hold, the one that began first. */
export function firstFailure(reads: Part<unknown>[]): ReadFailure | null {
  const failures = reads.map((r) => r.failure).filter(holds);
  return failures.sort((a, b) => a.since - b.since)[0] ?? null;
}

/** What the packs wrote of their actions in the last 24 h. `more`: Loki may have others, older. */
export type AuditAnswer = { lines: LokiQueryResponse; more: boolean };

/** What `fromWire` reads. The summaries and the jobs are one read per pack. */
export type WireParts = Omit<
  { [K in keyof WireBundle]: Part<WireBundle[K]> },
  'summaries' | 'packJobs' | 'audit'
> & {
  audit: Part<AuditAnswer>;
  summaries: Record<PackId, Part<SummaryV1>>;
  /** Supervision keeps no such list on a real site: its part never answers there. */
  packJobs: Record<PackId, Part<PackJob[]>>;
  inventory: Part<readonly InventoryHost[]>;
  /** When the store answered its board, which `fromWire` does not read. */
  board: ReadState;
};

/** A read with no answer yet. */
export const NO_PART: Part<never> = { data: null, at: null, failure: null };

/** Every read before its first answer. */
export const NO_PARTS: WireParts = {
  inventory: NO_PART,
  summaries: { supervision: NO_PART, operation: NO_PART, slurm: NO_PART },
  supervisionHosts: NO_PART,
  slurmHosts: NO_PART,
  alerts: NO_PART,
  silences: NO_PART,
  pending: NO_PART,
  audit: NO_PART,
  supervisionEvents: NO_PART,
  packJobs: { supervision: NO_PART, operation: NO_PART, slurm: NO_PART },
  jobs: NO_PART,
  board: { asOf: null, failure: null },
};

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
    audit: part({ lines: wire.audit, more: false }),
    supervisionEvents: part(wire.supervisionEvents),
    packJobs: {
      supervision: part(wire.packJobs.supervision),
      operation: part(wire.packJobs.operation),
      slurm: part(wire.packJobs.slurm),
    },
    jobs: part(wire.jobs),
    board: { asOf: now, failure: null },
  };
}
