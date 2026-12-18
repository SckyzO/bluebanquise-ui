/**
 * The height of the log viewer: `min` (default 4) to 16 lines of 1.375 rem, 1 rem of padding and
 * 1 rem under the lines for the sideways scrollbar (a line does not wrap), so that the bar never
 * takes the room of a line and starts a vertical scroll.
 */
export function logHeight(count: number, min = 4): string {
  return `${Math.min(Math.max(count, min), 16) * 1.375 + 2}rem`;
}
