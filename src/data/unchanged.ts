import type { Snapshot } from './model';

/**
 * A selector for `useSnapshot` that derives a new value from each snapshot. A tick builds a new
 * snapshot, so the value is new too, though most often equal: it is then given as it was, and what
 * reads it keeps its render (useSnapshot compares with Object.is). The value is compared as JSON.
 */
export function unchanged<T>(select: (s: Snapshot) => T): (s: Snapshot) => T {
  let last: { json: string; value: T } | null = null;
  return (snapshot) => {
    const value = select(snapshot);
    const json = JSON.stringify(value);
    if (last === null || last.json !== json) last = { json, value };
    return last.value;
  };
}
