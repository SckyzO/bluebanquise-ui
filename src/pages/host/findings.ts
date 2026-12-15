const NO_OUTPUT = 'The drift check failed and printed nothing.';

/** What the drift probe reported, one finding per line of its output. */
export function findingsOf(output: string): string[] {
  const lines = output.split('\n').filter((line) => line.trim() !== '');
  return lines.length > 0 ? lines : [NO_OUTPUT];
}
