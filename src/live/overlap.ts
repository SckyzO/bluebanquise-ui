// Where a read of Loki that repeats goes on from, and which of its lines are new.

/** How late a line may reach Loki, after its own time, and still be read. */
export const OVERLAP_MS = 10_000;

export type Overlap = {
  /** Where the next question starts, in nanoseconds, as Loki takes it; null before any line. */
  start(): string | null;
  /**
   * Those of `lines` that it has not given yet. `apartMs`: when several questions brought
   * them, one after the other, how long they took. The first may lack lines as old as that.
   */
  fresh<T extends { id: string; ts: number }>(lines: readonly T[], apartMs?: number): T[];
};

export function createOverlap(): Overlap {
  /** In whole milliseconds, as the lines have their time. */
  let from: number | null = null;
  /** The time of each line given since `from`, by its id. */
  const given = new Map<string, number>();

  return {
    start: () => (from === null ? null : String(BigInt(from) * 1_000_000n)),
    fresh(lines, apartMs = 0) {
      const added = lines.filter(({ id }) => !given.has(id));
      let newest = -Infinity;
      for (const { ts } of lines) newest = Math.max(newest, ts);
      if (newest === -Infinity) return added;
      // Never back: the ids from before are gone.
      from = Math.max(from ?? -Infinity, newest - OVERLAP_MS - apartMs);
      for (const { id, ts } of added) given.set(id, ts);
      for (const [id, ts] of given) if (ts < from) given.delete(id);
      return added;
    },
  };
}
