import { actionName } from './actionNames';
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
  record(entry: ActionRecord, user: string): void;
}

/** What `runAction` needs of a data source: its actions, and its store to record into. */
export const runEnvOf = (source: DataSource): RunActionEnv => ({
  act: source.act,
  record: (entry, user) => void source.store.recordAction(entry, user),
});

export interface RunResult {
  id: string;
  journalError: string | null;
}

// A probe changes nothing a person would look back for, so the journal skips it.
const PROBE = actionName('supervision', 'probe');

/**
 * Sends an action, then journals it. A pack that refuses throws and nothing is recorded; a
 * journal that refuses after the pack accepted keeps the action and reports why.
 */
export function runAction(env: RunActionEnv, request: ActionRequest, user: string): RunResult {
  const id = request.send(env.act);
  const action = request.journalAs === undefined ? request.name : request.journalAs;
  if (action === null || action === PROBE) return { id, journalError: null };
  try {
    env.record({ hosts: request.hosts, action, text: request.reason }, user);
  } catch (e) {
    return { id, journalError: e instanceof Error ? e.message : String(e) };
  }
  return { id, journalError: null };
}
