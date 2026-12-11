// The console log of a host, as the Operation pack API gives it.
import type { ConsoleLine } from '../model';
import type { OperationConsole } from '../wire';

// What a line of a console looks like: a note of conman, a unit systemd started, a failure.
function toneOf(text: string): ConsoleLine['tone'] {
  if (text.startsWith('[conman]')) return 'dim';
  if (/^\[\s+OK\s+\]/.test(text)) return 'ok';
  return /\b(error|failed|panic)\b/i.test(text) ? 'err' : null;
}

/**
 * The lines of a console answer. The POC reads the whole log at once (the first call of the page,
 * `reset` true), so `text` is the log: its last line is left as it is when the host has not ended
 * it yet, like a login prompt.
 */
export function fromConsole(answer: OperationConsole): ConsoleLine[] {
  if (answer.text === '') return [];
  const lines = answer.text.split('\n');
  if (lines.at(-1) === '') lines.pop();
  return lines.map((text) => ({ text, tone: toneOf(text) }));
}
