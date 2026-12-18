/** The height of the log viewer: `min` (default 4) to 16 lines of 1.375 rem, and 1 rem of padding. */
export function logHeight(count: number, min = 4): string {
  return `${Math.min(Math.max(count, min), 16) * 1.375 + 1}rem`;
}
