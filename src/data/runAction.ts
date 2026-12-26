import { actionName } from './actionNames';
import { isReturn } from './journalKinds';
import { leftProductionAt } from './production';
import type { BoardEntry, Snapshot } from './model';
import type { Actions, DataSource } from './source';

export interface ActionRequest {
  /** The action's name ("Drain", "End maintenance", "Silence"): what the journal records. */
  name: string;
  /** Every host it acts on, whatever the batches; empty for a silence with no host matcher. */
  hosts: string[];
  /** What the user typed; '' for an action that asks none. */
  reason: string;
  /** Sends it through `act`: the job id, or the silence id. */
  send: (act: Actions) => string;
  /** The name to record instead of `name`; null records nothing. */
  journalAs?: string | null;
  /** A power change sent in batches: how many. Its one entry, written with the first batch, has it. */
  batches?: number;
}

export interface ActionRecord {
  hosts: string[];
  action: string;
  text: string;
  /** End maintenance and Resume: when the hosts left production, as the client saw it. */
  outSince?: number | null;
  /** A power change sent in batches: how many batches it took. */
  batches?: number;
}

export interface RunActionEnv {
  act: Actions;
  /**
   * When the earliest of these hosts left production, as the client sees it now; null when none of
   * them did, or no pack says when. A way back already recorded on a host while it is still out
   * (End maintenance, then Resume) keeps the time it recorded.
   * An entry's `outSince` is the earliest across its node set, so a later action on part of that
   * set can carry a sibling's earlier time.
   */
  outSince(hosts: string[]): number | null;
  /** Writes the entry in the journal; rejects when the journal refuses it. */
  record(entry: ActionRecord, user: string): Promise<unknown>;
}

/** What `runAction` needs of a data source: its actions, and its store to record into. */
export const runEnvOf = (source: DataSource): RunActionEnv => ({
  act: source.act,
  outSince: (hosts) => {
    const snap: Snapshot = source.getSnapshot();
    const { back, lastUpdates } = snap.board;
    const marks: number[] = [];
    for (const name of hosts) {
      const host = snap.hosts.find((h) => h.name === name);
      const detail = source.hostDetail(name);
      if (host === undefined || detail?.status !== 'ready') continue;
      const at = leftProductionAt({
        detail: { ...detail, host },
        alerts: snap.alerts.filter((a) => a.host === name),
        events: snap.events.filter((e) => e.host === name),
        sources: snap.sources,
        reads: snap.reads,
        now: snap.now,
      });
      if (at === null) continue;
      marks.push(at);
      // A way back recorded on the node since then said when it left: once a maintenance that
      // began before the drain has ended, the packs say only the drain. The board holds the returns
      // of today and since the visit, and each node's newest entry of the week.
      const earlier = (e: BoardEntry | undefined) => {
        if (e === undefined || e.outSince === null || e.at < at || !isReturn(e.action)) return;
        if (e.hosts.includes(name)) marks.push(e.outSince);
      };
      for (const e of back) earlier(e);
      earlier(lastUpdates.get(name));
    }
    return marks.length === 0 ? null : Math.min(...marks);
  },
  record: (entry, user) => source.store.recordAction(entry, user),
});

export interface RunResult {
  id: string;
  /** Why the journal refused the entry; null once it took it, or with nothing to record. */
  journal: Promise<string | null>;
}

// A probe changes nothing a person would look back for, so the journal skips it.
const PROBE = actionName('supervision', 'probe');

/**
 * Writes in the journal with `record`, in the call, and gives why it refused, null once it took the
 * entry. Never rejects: the pack has answered already, whatever the journal says.
 */
export async function refusalOf(record: () => Promise<unknown>): Promise<string | null> {
  try {
    await record();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * Sends an action, then journals it, both in the call: the Director replays minutes in one go, and
 * each entry has the time of its action. A pack that refuses throws and nothing is recorded; a
 * journal that refuses after the pack accepted keeps the action, and `journal` says why.
 */
export function runAction(env: RunActionEnv, request: ActionRequest, user: string): RunResult {
  const action = request.journalAs === undefined ? request.name : request.journalAs;
  // The two ways back to production say when the hosts had left it, read before sending: once the
  // pack has acted, the hosts are no longer out.
  const wayBack = isReturn(action);
  const outSince = wayBack ? env.outSince(request.hosts) : null;
  const id = request.send(env.act);
  if (action === null || action === PROBE) return { id, journal: Promise.resolve(null) };
  const entry: ActionRecord = {
    hosts: request.hosts,
    action,
    text: request.reason,
    ...(wayBack ? { outSince } : {}),
    ...(request.batches === undefined ? {} : { batches: request.batches }),
  };
  return { id, journal: refusalOf(() => env.record(entry, user)) };
}
