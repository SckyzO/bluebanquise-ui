// The differences between the real packs and the lab that stay, each with its reason. A new one fails
// make lab-packs, and so does an exception that matches nothing any more.
import type { Difference } from './compare.ts';
import type { Part } from './seen.ts';

export interface Exception {
  /** `*` stands for one segment: `healthy/*`, `*\/events`. Each one must match something. */
  cases: string[];
  part: Part;
  /** The path of the difference. `*` stands for one segment between dots. */
  path: string;
  real: string;
  lab: string;
  reason: string;
  /** The issue of the planned fix. */
  issue?: number;
}

export const SUPERVISION: Exception[] = [];

/** Whether `name` is `pattern`, where a `*` stands for one whole segment between separators. */
function matches(pattern: string, name: string, separator: string): boolean {
  const wanted = pattern.split(separator);
  const given = name.split(separator);
  return (
    wanted.length === given.length &&
    wanted.every((segment, i) => segment === '*' || segment === given[i])
  );
}

export function applyExceptions(
  found: Difference[],
  exceptions: Exception[]
): {
  left: Difference[];
  /** Each case pattern that matched no difference. */
  unused: { exception: Exception; cases: string }[];
} {
  const patterns = exceptions.flatMap((exception) =>
    exception.cases.map((cases) => ({ exception, cases }))
  );
  const used = new Set<(typeof patterns)[number]>();
  const left = found.filter((difference) => {
    const covering = patterns.filter(
      ({ exception, cases }) =>
        exception.part === difference.part &&
        exception.real === difference.real &&
        exception.lab === difference.lab &&
        matches(exception.path, difference.path, '.') &&
        matches(cases, difference.case, '/')
    );
    covering.forEach((pattern) => used.add(pattern));
    return covering.length === 0;
  });
  return { left, unused: patterns.filter((pattern) => !used.has(pattern)) };
}
