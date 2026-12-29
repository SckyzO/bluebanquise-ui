/**
 * The tile that a key goes to from the one at `at`, in a line that may wrap: Left and Right along
 * it, Home and End to its ends, Up and Down to the nearest tile of the row over or under, as the
 * tiles are drawn. Null for any other key, and where no row is that way: the key is the page's.
 */
export function tileAfter(tiles: readonly HTMLElement[], at: number, key: string): number | null {
  if (key === 'Home') return 0;
  if (key === 'End') return tiles.length - 1;
  if (key === 'ArrowLeft') return Math.max(at - 1, 0);
  if (key === 'ArrowRight') return Math.min(at + 1, tiles.length - 1);
  if (key !== 'ArrowUp' && key !== 'ArrowDown') return null;

  const down = key === 'ArrowDown' ? 1 : -1;
  const from = tiles[at]!.getBoundingClientRect();
  let best: { index: number | null; rows: number; across: number } = {
    index: null,
    rows: Infinity,
    across: Infinity,
  };
  tiles.forEach((tile, index) => {
    const to = tile.getBoundingClientRect();
    const rows = (to.top - from.top) * down;
    const across = Math.abs(to.left - from.left);
    if (rows > 0 && (rows < best.rows || (rows === best.rows && across < best.across))) {
      best = { index, rows, across };
    }
  });
  return best.index;
}
