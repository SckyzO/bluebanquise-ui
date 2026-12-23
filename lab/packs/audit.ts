// The AUDIT lines of a pack's log, by case. The runner marks both logs: around each write, it sends a
// form, which both sides refuse with an AUDIT line that carries the X-BlueBanquise-Job header.

const MARK = 'case:';

/** What a mark carries in X-BlueBanquise-Job. */
export const markOf = (caseName: string): string => `${MARK}${caseName}`;

/** What closes a case. The lines after it belong to none: `prepare` writes too, not the same on both sides. */
export const END = MARK;

/** `name="value"`, the value quoted as JSON quotes it. */
const FIELD = /(\w+)=("(?:[^"\\]|\\.)*")/g;

/** The lines between a case's mark and the next one, the marks' own lines left out. */
export function auditByCase(log: string): Map<string, Record<string, string>[]> {
  const cases = new Map<string, Record<string, string>[]>();
  let current: Record<string, string>[] | null = null;
  for (const line of log.split('\n')) {
    if (!line.startsWith('AUDIT ')) continue;
    const fields: Record<string, string> = {};
    for (const [, name, value] of line.matchAll(FIELD)) fields[name] = JSON.parse(value) as string;
    if (fields.job === END) {
      current = null;
    } else if (fields.job?.startsWith(MARK)) {
      current = [];
      cases.set(fields.job.slice(MARK.length), current);
    } else {
      current?.push(fields);
    }
  }
  return cases;
}
