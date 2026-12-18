import type { World } from '../../src/sim/world';

// The AUDIT lines the packs print to their journal, which the site prints as they come.

/**
 * A printer of the world's journal. Each call gives `out` the lines that came after the last one
 * printed, oldest first: all the lines held, when that one has left the capped journal. The lines
 * already there at creation are the run's past, never printed.
 */
export function createJournalPrinter(world: World, out: (line: string) => void): () => void {
  // The newest line printed or passed over: the journal is newest first.
  let last = world.journal[0];
  return () => {
    const seen = last === undefined ? -1 : world.journal.indexOf(last);
    const fresh = seen < 0 ? world.journal : world.journal.slice(0, seen);
    if (fresh.length === 0) return;
    last = fresh[0];
    for (let i = fresh.length - 1; i >= 0; i--) out(fresh[i].line);
  };
}
