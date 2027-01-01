// What is new since the visit, for every place that says it.
import { useContext, useMemo, useRef } from 'react';
import type { NewsPlace } from '../../app/preferences';
import { usePreferences } from '../../app/preferencesContext';
import { LoginBlockedContext, LoginRefusedContext, useRole } from '../../app/role';
import { useTimeZone } from '../../app/time';
import { useReader } from '../../app/useReader';
import { shortAge } from '../../data/age';
import type { Snapshot } from '../../data/model';
import { HOST_LIST, noDataText, waitingForStore } from '../../data/noData';
import { holds } from '../../data/normalize/parts';
import { outagesOf, type OutageId } from '../../data/outages';
import { sentence } from '../../data/sentence';
import { servicesOf, type Reader } from '../../data/services';
import { selectSnapshot, useSnapshot, useSource } from '../../data/source';
import { bbuiSilence, silence } from '../../data/troubles';
import {
  handoverOf,
  handoverText,
  newIssuesOf,
  type HandoverText,
  type NewIssue,
} from '../../pages/operations/handover';
import { noFreshDataSince } from '../../pages/operations/missing';
import type { NowData } from '../../pages/operations/useOperations';
import { sayFailure } from '../useStoreWrite';

export interface News extends HandoverText {
  /** All its counts together. 0 only with `unknown`. */
  total: number;
  /** It starts at the last visit, and not 24 hours ago. */
  fromVisit: boolean;
  /** The new issues, the newest first. */
  issues: NewIssue[];
  /**
   * With nothing to count, which source is missing, "What is new is not known: Slurm has not
   * answered for 12 min.": that nothing is new would be false.
   */
  unknown: string | null;
  /** Moves the visit to now, which empties the news everywhere. Whether it went through. */
  markSeen: () => Promise<boolean>;
}

/** What gives BBUI the issues and the last visit. */
const NEWS_FROM: ReadonlySet<OutageId> = new Set([
  'inventory',
  'supervision',
  'slurm',
  'alertmanager',
  'board',
]);

/**
 * Which source leaves the news not known, as a sentence: BBUI itself, or else one that is down or
 * gives old data, by the rules of the banner and of the word about the services, so that the three
 * agree. Null for one that is only awaited since the page opened.
 */
function missingOf(s: Snapshot, reader: Reader, timeZone: string | undefined): string | null {
  if (s.bbui !== null) return `${bbuiSilence(s.bbui)} for ${shortAge(s.bbui.since, s.now)}.`;
  const outage = outagesOf(s).find(({ id }) => NEWS_FROM.has(id));
  if (outage !== undefined) {
    const { name, since, why, answers, unreadable } = outage;
    if (answers) return sentence(why);
    return `${silence([name], unreadable)} for ${shortAge(since ?? s.now, s.now)}.`;
  }
  // The banner leaves this one to the pages.
  const { inventory } = s.reads;
  if (holds(inventory.failure) && !inventory.failure.unsure)
    return noDataText({ read: inventory, source: HOST_LIST });
  const old = servicesOf(s, reader).find(({ id, state }) => state === 'old' && NEWS_FROM.has(id));
  return old === undefined || old.since === null
    ? null
    : `${noFreshDataSince(old.name, old.since, s.now, timeZone)}.`;
}

const selectNone = () => null;

/**
 * What is new since the last "Mark as seen", or in the last 24 hours with none. Null while there is
 * nothing to say: nothing is new, or the store, which has the last visit, has not answered yet.
 * Null too in every `place` but the one chosen in Profile, where nothing is read nor counted.
 *
 * "Mark as seen" is a personal marker, not an action on the cluster, so a viewer may use it and it
 * does not go through `useStoreWrite`. One mark at a time: a second click gets the answer of the
 * first. A toast says why one failed.
 */
export function useNews(place: NewsPlace, now: NowData | null): News | null {
  const isHere = usePreferences().preferences.news === place && now !== null;
  const { store, can } = useSource();
  const { user, canRead } = useRole();
  const reader = useReader();
  const refused = useContext(LoginRefusedContext);
  const blocked = useContext(LoginBlockedContext);
  const timeZone = useTimeZone();
  const snapshot = useSnapshot(isHere ? selectSnapshot : selectNone);
  const read = useMemo(() => {
    if (!isHere || snapshot === null) return null;
    const handover = handoverOf(now.items, now.board, snapshot);
    return { handover, issues: newIssuesOf(now.items, handover.since, canRead) };
  }, [isHere, now, snapshot, canRead]);
  const underWay = useRef<Promise<boolean> | null>(null);

  if (read === null || snapshot === null || waitingForStore(snapshot.reads) !== null) return null;
  const { handover, issues } = read;
  const text = handoverText(handover, canRead, snapshot.now, timeZone, can);
  const total = text.counts.reduce((sum, { count }) => sum + count, 0);
  // Every read fails then, and no source is at fault: the banner says why.
  const isLoginFault = refused || blocked !== null;
  const missing = total === 0 && !isLoginFault ? missingOf(snapshot, reader, timeZone) : null;
  if (total === 0 && missing === null) return null;

  const mark = async () => {
    try {
      await store.markRead(user);
      return true;
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      sayFailure(e, 'Not marked as seen');
      return false;
    } finally {
      underWay.current = null;
    }
  };
  return {
    ...text,
    total,
    fromVisit: handover.fromVisit,
    issues,
    unknown: missing && `What is new is not known: ${missing}`,
    markSeen: () => (underWay.current ??= mark()),
  };
}
