import { actionName } from './actionNames';
import { leftProductionAt } from './production';
import type { Snapshot } from './model';
import type { Actions, DataSource } from './source';

export interface ActionRequest {
  /** The action's name ("Drain", "End maintenance", "Silence"): what the journal records. */
  name: string;
  /** The hosts it acts on; empty for a silence with no host matcher. */
  hosts: string[];
  /** What the user typed; '' for an action that asks none. */
  reason: string;
  /** Sends it through `act`: the job id, or the silence id. */
  send: (act: Actions) => string;
  /** The name to record instead of `name`; null records nothing. */
  journalAs?: string | null;
}

export interface ActionRecord {
  hosts: string[];
  action: string;
  text: string;
  /** End maintenance and Resume: when the hosts left production, as the client saw it. */
  outSince?: number | null;
}

export interface RunActionEnv {
  act: Actions;
  /**
   * When the earliest of these hosts left production, as the client sees it now; null when none of
   * them did, or no pack says when.
   */
  outSince(hosts: string[]): number | null;
  record(entry: ActionRecord, user: string): void;
}

/** What `runAction` needs of a data source: its actions, and its store to record into. */
export const runEnvOf = (source: DataSource): RunActionEnv => ({
  act: source.act,
  outSince: (hosts) => {
    const snap: Snapshot = source.getSnapshot();
    const marks: number[] = [];
    for (const name of hosts) {
      const host = snap.hosts.find((h) => h.name === name);
      const detail = source.hostDetail(name);
      if (host === undefined || detail === null) continue;
      const at = leftProductionAt({
        detail: { ...detail, host },
        alerts: snap.alerts.filter((a) => a.host === name),
        events: snap.events.filter((e) => e.host === name),
        sources: snap.sources,
      });
      if (at !== null) marks.push(at);
    }
    return marks.length === 0 ? null : Math.min(...marks);
  },
  record: (entry, user) => void source.store.recordAction(entry, user),
});

export interface RunResult {
  id: string;
  journalError: string | null;
}

// A probe changes nothing a person would look back for, so the journal skips it.
const PROBE = actionName('supervision', 'probe');

// The two ways back to production: the journal says when the hosts had left it.
const WAY_BACK = [actionName('supervision', 'maintenance stop'), actionName('slurm', 'resume')];

/**
 * Sends an action, then journals it. A pack that refuses throws and nothing is recorded; a
 * journal that refuses after the pack accepted keeps the action and reports why.
 */
export function runAction(env: RunActionEnv, request: ActionRequest, user: string): RunResult {
  const action = request.journalAs === undefined ? request.name : request.journalAs;
  // Read before sending: once the pack has acted, the hosts are no longer out.
  const wayBack = action !== null && WAY_BACK.includes(action);
  const outSince = wayBack ? env.outSince(request.hosts) : null;
  const id = request.send(env.act);
  if (action === null || action === PROBE) return { id, journalError: null };
  try {
    env.record(
      {
        hosts: request.hosts,
        action,
        text: request.reason,
        ...(wayBack ? { outSince } : {}),
      },
      user
    );
  } catch (e) {
    return { id, journalError: e instanceof Error ? e.message : String(e) };
  }
  return { id, journalError: null };
}
