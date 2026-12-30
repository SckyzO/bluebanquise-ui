// BBUI's store on the simulator's world, as one user calls it: the operations of
// src/store/operations.ts, answered at once. The DataSource reaches the store through it.
import type { Identity } from '../data/source';
import type { PlanOperations, SilenceLinkOperations, StoreOperations } from '../store/operations';
import { journalPage, newestRecords, threadOf } from '../store/reads';
import { needAdmin, needReader, needWriter } from '../store/roles';
import {
  addLogbookEntry,
  addNote,
  claimHosts,
  linkSilence,
  markRead,
  recordAction,
  releaseHosts,
  removeText,
  reportFirstSeen,
} from './bbui';
import { cancelPlan, createPlan, endPlan, startPlan } from './planner';
import { bbuiHost, boardOf } from './serialize/bbui';
import type { World } from './world';

/**
 * The store of `w` as `who` calls it, who writes as the author. Each method answers at once: a
 * refusal throws. Its methods give plain values, not promises. The role is checked here, first: the
 * functions of bbui.ts and planner.ts write for whoever they are told.
 */
export function simStore(w: World, who: Identity) {
  return {
    host: (name) => bbuiHost(w, name, who),
    board: (today) => boardOf(w, who, today),
    journal(q) {
      needReader(who);
      return journalPage(w.bbui.entries, q);
    },
    thread(hosts, since) {
      needReader(who);
      return threadOf(w.bbui.entries, hosts, since);
    },
    records(hosts) {
      needReader(who);
      return newestRecords(w.bbui.entries, hosts);
    },
    addNote(hosts, text) {
      needWriter(who);
      return addNote(w, hosts, text, who.user).id;
    },
    addLogbookEntry(host, entry) {
      needWriter(who);
      return addLogbookEntry(w, host, entry, who.user).id;
    },
    recordAction(record) {
      needWriter(who);
      return recordAction(w, record, who.user).id;
    },
    removeText(id, reason) {
      needAdmin(who);
      removeText(w, id, reason, who.user);
    },
    claim(hosts, takeOver) {
      needWriter(who);
      return claimHosts(w, hosts, who.user, takeOver);
    },
    release(hosts) {
      needWriter(who);
      releaseHosts(w, hosts, who.user);
    },
    // A viewer has a last visit too.
    markRead: () => markRead(w, who.user),
    reportFirstSeen(at, keys, ended, heldOnly) {
      needWriter(who);
      reportFirstSeen(w, at, keys, ended, heldOnly);
    },
    plan(input) {
      needWriter(who);
      return createPlan(w, input, who.user).id;
    },
    cancelPlan(id, reason) {
      needWriter(who);
      cancelPlan(w, id, reason, who.user);
    },
    endPlan(id, reason) {
      needWriter(who);
      endPlan(w, id, reason, who.user);
    },
    startPlan(id) {
      needWriter(who);
      startPlan(w, id, who.user);
    },
    linkSilence(silenceId, hosts) {
      needWriter(who);
      linkSilence(w, silenceId, hosts);
    },
  } satisfies StoreOperations & PlanOperations & SilenceLinkOperations;
}
