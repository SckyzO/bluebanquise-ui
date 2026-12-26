// What Now and its tiles say of a source that has no fresh data: a count of none is then no zero.
import { formatWhen } from '../../app/time';
import { noDataText, type Unanswered } from '../../data/noData';

/** A source with no fresh data: since when, null when it never gave any. */
export interface Missing extends Unanswered {
  since: number | null;
}

/** "Slurm has no fresh data since 08:50 UTC", as its notice, the empty table and the panel say. */
export function noFreshDataSince(
  source: string,
  since: number,
  now: number,
  timeZone: string | undefined
): string {
  return `${source} has no fresh data since ${formatWhen(since, now, timeZone)}`;
}

/** The same, or "No data yet from Slurm": the title of what is empty for want of the source. */
export function missingTitle(
  { source, since }: Missing,
  now: number,
  timeZone: string | undefined
): string {
  return since === null
    ? `No data yet from ${source}`
    : noFreshDataSince(source, since, now, timeZone);
}

/** The line under a count: "Slurm data is stale", or why the source has given nothing yet. */
export const missingLine = (missing: Missing): string =>
  missing.since === null ? noDataText(missing) : `${missing.source} data is stale`;
