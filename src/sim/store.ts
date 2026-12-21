// BBUI's store on the simulator's world, as one user calls it: the operations of
// src/store/operations.ts, answered at once. The DataSource reaches the store through it.
import type { Identity } from '../data/source';
import type { StoreOperations } from '../store/operations';
import { JOURNAL_FOR_OPERATORS, THREAD_FOR_OPERATORS, readsText } from '../store/roles';
import {
  addLogbookEntry,
  addNote,
  claimHosts,
  linkSilence,
  markRead,
  recordAction,
  releaseHosts,
  reportFirstSeen,
} from './bbui';
import { cancelPlan, createPlan, endPlan } from './planner';
import { bbuiHost, boardOf, journalPage, threadOf } from './serialize/bbui';
import type { World } from './world';

/**
 * The store of `w` as `who` calls it, who writes as the author. Each method answers at once: a
 * refusal throws. Its methods give plain values, not promises.
 */
export function simStore(w: World, who: Identity) {
  return {
    host: (name) => bbuiHost(w, name),
    board: (today) => boardOf(w, who, today),
    journal(q) {
      if (!readsText(who.role)) throw new Error(JOURNAL_FOR_OPERATORS);
      return journalPage(w.bbui.entries, q);
    },
    thread(hosts, since) {
      if (!readsText(who.role)) throw new Error(THREAD_FOR_OPERATORS);
      return threadOf(w.bbui.entries, hosts, since);
    },
    addNote: (hosts, text) => addNote(w, hosts, text, who.user).id,
    addLogbookEntry: (host, entry) => addLogbookEntry(w, host, entry, who.user).id,
    recordAction: (record) => recordAction(w, record, who.user).id,
    claim: (hosts, takeOver) => claimHosts(w, hosts, who.user, takeOver),
    release: (hosts) => releaseHosts(w, hosts, who.user),
    markRead: () => markRead(w, who.user),
    reportFirstSeen(at, keys) {
      // A viewer's report changes nothing here, and the server answers it 403: its keys carry
      // Slurm reasons.
      if (!readsText(who.role)) return;
      reportFirstSeen(w, at, keys);
    },
    plan: (input) => createPlan(w, input, who.user).id,
    cancelPlan: (id, reason) => cancelPlan(w, id, reason, who.user),
    endPlan: (id, reason) => endPlan(w, id, reason, who.user),
    linkSilence: (silenceId, hosts) => linkSilence(w, silenceId, hosts),
  } satisfies StoreOperations;
}
