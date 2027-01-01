// The services of the site, and whether each one answers: one rule for the word at the top of the
// Overview and for the banner.
import type { Snapshot, SourceId } from './model';
import { isPack, lostOf, outagesOf, SERVICE_READS } from './outages';
import { isInstalled } from './packs';
import { isStale } from './rules';
import { SOURCE_NAMES } from './sourceNames';

/**
 * `waiting`: it has not answered yet, and nothing says that it will not; or nobody knows, while BBUI
 * itself does not answer and until the service is asked again.
 */
export type ServiceState = 'ok' | 'old' | 'down' | 'waiting';

export type Service = {
  id: SourceId;
  name: string;
  state: ServiceState;
  /**
   * Since when a service that is down gives nothing; else the time of its data, or of its last answer
   * while nobody knows how it is. null for none.
   */
  since: number | null;
  /** What the pages miss while it is not well. */
  lost: string;
  /** Why it is down; null while it is not. */
  why: string | null;
};

/** What the reader has: the role that reads the logs, and a site with Loki. */
export type Reader = { canRead: boolean; hasLoki: boolean };

/** Why a service is not counted; null for one that is. */
export function absenceOf(
  id: SourceId,
  { sources }: Pick<Snapshot, 'sources'>,
  { canRead, hasLoki }: Reader
): string | null {
  if (isPack(id) && !isInstalled(sources[id])) return 'Not installed on this site';
  if (id === 'loki' && !hasLoki) return 'Not configured on this site';
  // A viewer never reads it, on any site.
  if (id === 'loki' && !canRead) return 'For operators only';
  return null;
}

/**
 * The time of the old data that a service gives, though nothing says that it is down; null while its
 * data is fresh. A pack dates its data itself, and is judged when it answered: the time between two
 * reads, one missed read, a hidden tab and a sleep are not its fault. A tool is asked again long
 * before its data is old, so only the time when nobody asked makes it so: it is not old until a
 * question asked since has failed, which `since` dates after the last answer.
 */
function oldSince(id: SourceId, { sources, reads, now }: Snapshot): number | null {
  const { asOf, refresh } = sources[id];
  if (refresh === null) return null;
  if (isPack(id)) {
    const answeredAt = reads[SERVICE_READS[id][0]].asOf;
    return answeredAt !== null && isStale(asOf, refresh, answeredAt) ? asOf : null;
  }
  const old = SERVICE_READS[id].flatMap((read) => {
    const { asOf: at, failure } = reads[read];
    const isOld = at !== null && failure !== null && failure.since > at;
    return isOld && isStale(at, refresh, now) ? [at] : [];
  });
  return old.length === 0 ? null : Math.min(...old);
}

/** The time of the data of the main read of a service; null before the first. */
function dataTime(id: SourceId, { sources, reads }: Snapshot): number | null {
  const { asOf } = reads[SERVICE_READS[id][0]];
  // A pack gives the age of its data, older than the read. A Slurm pack that has just started
  // answers, with nothing of its nodes yet.
  return isPack(id) && asOf !== null ? sources[id].asOf || null : asOf;
}

/** The services that the site has, that are set up and that the role reads, in one order. */
export function servicesOf(s: Snapshot, reader: Reader): Service[] {
  const isBbuiOut = s.bbui !== null;
  const outages = new Map((isBbuiOut ? [] : outagesOf(s)).map((outage) => [outage.id, outage]));
  return SOURCE_NAMES.filter(({ id }) => absenceOf(id, s, reader) === null).map(({ id, name }) => {
    const outage = outages.get(id);
    if (outage !== undefined) {
      const { since, answered, why } = outage;
      return { id, name, state: 'down', since, lost: lostOf(id, answered), why };
    }
    const isUnknown = isBbuiOut || SERVICE_READS[id].some((read) => s.reads[read].failure?.unsure);
    const old = oldSince(id, s);
    if (old !== null && !isUnknown)
      return { id, name, state: 'old', since: old, lost: lostOf(id, true), why: null };
    // Nobody knows more than when it last answered well.
    const at = isUnknown && old === null ? s.reads[SERVICE_READS[id][0]].asOf : dataTime(id, s);
    const state = isUnknown || at === null ? 'waiting' : 'ok';
    return { id, name, state, since: at, lost: lostOf(id, at !== null), why: null };
  });
}
