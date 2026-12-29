// What changes with the size of the cluster, and its numbers in words.

/** The most hosts that a page draws or lists one by one. */
const MARKS_MAX = 1000;

/**
 * Whether the pages read a cluster of so many hosts by rack, and put its whole racks first in each
 * stage.
 */
export const isLarge = (hosts: number): boolean => hosts > MARKS_MAX;

/** "488", "9 447": a no-break space between the thousands. */
export const countText = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0');
