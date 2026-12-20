import type { World } from '../../src/sim/world';

// The AUDIT lines the packs print to their journal, which the site prints as they come.

/**
 * A printer of the world's journal. Each call gives `out` the entries that came after the last one
 * printed, oldest first: all the lines held, when that one has left the capped journal. The lines
 * already there at creation are the run's past, never printed; so are those of a world that
 * `world()` gives in place of the one printed, a reset's, when the printer first sees it.
 */
export function createJournalPrinter(
  world: () => World,
  out: (entry: World['journal'][number]) => void
): () => void {
  let printed = world();
  // The newest line printed or passed over: the journal is newest first.
  let last = printed.journal[0];
  return () => {
    const current = world();
    if (current !== printed) {
      printed = current;
      last = current.journal[0];
      return;
    }
    const journal = printed.journal;
    const seen = last === undefined ? -1 : journal.indexOf(last);
    const fresh = seen < 0 ? journal : journal.slice(0, seen);
    if (fresh.length === 0) return;
    last = fresh[0];
    for (let i = fresh.length - 1; i >= 0; i--) out(fresh[i]);
  };
}
