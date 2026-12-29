// What happened on the cluster, in one list: the events, and the jobs of the packs. The same action
// can come from both, and from the audit of its pack: each is told once.
import { groupEvents, type GroupedEvent } from './groupEvents';
import type { ActionJob, ClusterEvent } from './model';

export type Happened =
  { kind: 'event'; ts: number; event: GroupedEvent } | { kind: 'job'; ts: number; job: ActionJob };

/** The most rows of the list. */
export const HAPPENED_MAX = 30;

/** How far apart an audit line and Supervision's event of the same action can be. */
const PAIR_MS = 10_000;

/** The actions of Supervision that it has an event of too, by their name in its audit. */
export const OWN_EVENTS: Readonly<Record<string, ClusterEvent['kind']>> = {
  acknowledge: 'Acknowledge',
  'maintenance.start': 'MaintenanceStart',
  'maintenance.stop': 'MaintenanceEnd',
  note: 'Note',
};
const DONE_KINDS: ReadonlySet<ClusterEvent['kind']> = new Set([
  'AUDIT',
  ...Object.values(OWN_EVENTS),
]);

/**
 * Whether Supervision's own events tell an audit line: one of its kind on each of its hosts. Stricter
 * than a host's page (hostEvents.ts), since the feed does not keep every event of the cluster.
 */
function toldBySupervision(events: readonly ClusterEvent[]): (e: ClusterEvent) => boolean {
  const times = new Map<string, number[]>();
  for (const { src, audit, kind, host, ts } of events) {
    if (src !== 'supervision' || audit !== undefined || host === null) continue;
    const key = `${kind}|${host}`;
    const known = times.get(key);
    if (known === undefined) times.set(key, [ts]);
    else known.push(ts);
  }
  return ({ src, audit, ts }) => {
    if (src !== 'supervision' || !audit?.accepted || audit.hosts.length === 0) return false;
    const kind = OWN_EVENTS[audit.action];
    return (
      kind !== undefined &&
      audit.hosts.every((host) =>
        times.get(`${kind}|${host}`)?.some((at) => Math.abs(at - ts) <= PAIR_MS)
      )
    );
  };
}

/**
 * The newest rows of `events`, newest first, and of `actions`, each action once: by its job, which
 * has the result, else by Supervision's event, else by the line of its pack's audit. A line that
 * refused the request stays beside them. The jobs of Supervision are left out: a real one gives no
 * list of them. `since` is null for as far back as they go.
 */
export function happened(
  events: readonly ClusterEvent[],
  actions: readonly ActionJob[],
  { only, since }: { only: 'all' | 'actions'; since: number | null }
): Happened[] {
  const jobs = actions.filter((job) => job.pack !== 'supervision');
  const ids = new Set(jobs.map((job) => job.id));
  const hasJob = ({ audit }: ClusterEvent) =>
    audit?.accepted === true && audit.jobId !== null && ids.has(audit.jobId);
  const isTold = toldBySupervision(events);
  const isRecent = (ts: number) => since === null || ts >= since;
  const shown = events.filter(
    (e) => isRecent(e.ts) && (only === 'all' || DONE_KINDS.has(e.kind)) && !hasJob(e) && !isTold(e)
  );
  const rows: Happened[] = [
    ...groupEvents(shown).map((event) => ({ kind: 'event' as const, ts: event.ts, event })),
    ...jobs
      .filter((job) => isRecent(job.started))
      .map((job) => ({ kind: 'job' as const, ts: job.started, job })),
  ];
  return rows.sort((a, b) => b.ts - a.ts).slice(0, HAPPENED_MAX);
}
