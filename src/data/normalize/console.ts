// The console log of a host, as the Operation pack API gives it.
import type { ConsoleLine } from '../model';
import type { OperationConsole } from '../wire';

// The date conman puts in front of a line, but not in front of its own notes.
const DATE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2} /;

/** The lines a reader keeps: the oldest ones go first. */
export const CONSOLE_LINES_MAX = 5_000;

// What a line of a console looks like, past its date: a note of conman, a unit systemd started, a
// failure.
function toneOf(text: string): ConsoleLine['tone'] {
  const line = text.replace(DATE, '');
  if (line.startsWith('<ConMan>')) return 'dim';
  if (/^\[\s+OK\s+\]/.test(line)) return 'ok';
  return /\b(error|failed|panic)\b/i.test(line) ? 'err' : null;
}

/**
 * What a reader has of a console. `open`: the last line has no line feed yet, like a login prompt,
 * and what comes next goes on with it. `nextId` is the id of the next line: after a `reset` that
 * brings no text, `lines` no longer says which ones were used.
 */
export type ConsoleText = { lines: ConsoleLine[]; open: boolean; nextId: number };

/** Before the first answer. */
export const NO_CONSOLE: ConsoleText = { lines: [], open: false, nextId: 0 };

/** The text after `next`, from the start on `reset`. A line keeps its id for as long as it stays. */
export function appendConsole(before: ConsoleText, next: OperationConsole): ConsoleText {
  if (next.text === '' && !next.reset) return before;
  const texts = next.text.split('\n');
  const open = texts.at(-1) !== '';
  if (!open) texts.pop();
  const lines = next.reset ? [] : [...before.lines];
  if (!next.reset && before.open) {
    const last = lines.pop()!;
    const text = last.text + texts.shift()!;
    lines.push({ id: last.id, text, tone: toneOf(text) });
  }
  let { nextId } = before;
  for (const text of texts) lines.push({ id: nextId++, text, tone: toneOf(text) });
  return { lines: lines.slice(-CONSOLE_LINES_MAX), open, nextId };
}
