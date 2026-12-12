/** The height of the log viewer: 4 to 16 lines of 1.375 rem, and 1 rem of padding. */
export function logHeight(count: number): string {
  return `${Math.min(Math.max(count, 4), 16) * 1.375 + 1}rem`;
}
