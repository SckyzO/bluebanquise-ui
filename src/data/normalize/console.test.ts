import { describe, expect, it } from 'vitest';
import type { OperationConsole } from '../wire';
import { appendConsole, CONSOLE_LINES_MAX, NO_CONSOLE, type ConsoleText } from './console';

const answer = (text: string, reset = false): OperationConsole => ({
  offset: text.length,
  inode: 7,
  reset,
  text,
});

/** What a reader has after the whole log, `first`, then what was written since. */
const read = (first: string, ...then: string[]): ConsoleText =>
  then.reduce(
    (text, next) => appendConsole(text, answer(next)),
    appendConsole(NO_CONSOLE, answer(first, true))
  );
const textsOf = ({ lines }: ConsoleText) => lines.map((l) => l.text);

describe('appendConsole', () => {
  it('gives one line per line of the log, the last one as it is when it is not finished', () => {
    const text = read('Rocky Linux 9.6\n\nc001 login: ');
    expect(textsOf(text)).toEqual(['Rocky Linux 9.6', '', 'c001 login: ']);
    expect(text.open).toBe(true);
  });

  it('does not make a line of the end of the last new line', () => {
    const text = read('a\nb\n');
    expect(textsOf(text)).toEqual(['a', 'b']);
    expect(text.open).toBe(false);
  });

  it('gives no line for an empty log', () => {
    expect(read('').lines).toEqual([]);
  });

  it('tells the conman notes, the units that started, and the errors', () => {
    const { lines } = read(
      [
        '<ConMan> Console [c001] connected to "ssh.exp" (pid 1106).',
        '[  OK  ] Started OpenSSH server daemon.',
        '[10834.551902] EXT4-fs error (device nvme0n1p3): reading directory lblock 0',
        '[    2.418233] mlx5_core 0000:a1:00.0: firmware version: 28.43.1014',
        '[FAILED] Failed to start Slurm node daemon.',
      ].join('\n')
    );
    expect(lines.map((l) => l.tone)).toEqual(['dim', 'ok', 'err', null, 'err']);
  });

  it('looks past the date conman puts in front of a line, and keeps it in the text', () => {
    const expected = [
      { text: '<ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.', tone: 'dim' },
      { text: '2026-12-24 09:30:33 c001 login: ', tone: null },
      { text: '2026-12-24 09:30:36 [  OK  ] Started OpenSSH', tone: 'ok' },
      { text: '2026-12-24 09:30:37 [FAILED] Failed to start Slurm node daemon.', tone: 'err' },
    ];
    expect(read(expected.map((l) => l.text).join('\n')).lines).toMatchObject(expected);
  });

  it('goes on with a line that has no line feed yet, and starts another after one that has', () => {
    const goesOn = read('abc', 'def');
    expect(textsOf(goesOn)).toEqual(['abcdef']);
    // The same line for a viewer, which keeps its lines by id.
    expect(goesOn.lines[0].id).toBe(read('abc').lines[0].id);
    expect(textsOf(read('abc\n', 'def'))).toEqual(['abc', 'def']);
    expect(textsOf(read('abc', '\ndef'))).toEqual(['abc', 'def']);
  });

  it('ends an open line with the line feed alone, and makes an empty line of the next one', () => {
    expect(read('abc', '\n')).toMatchObject({ lines: [{ text: 'abc' }], open: false });
    expect(textsOf(read('abc', '\n', '\n', 'def'))).toEqual(['abc', '', 'def']);
  });

  it('reads the tone of a line that goes on in its whole text', () => {
    const cut = read('2026-12-24 09:30:36 [  O');
    expect(cut.lines[0].tone).toBeNull();
    expect(appendConsole(cut, answer('K  ] Started OpenSSH')).lines).toEqual([
      { id: cut.lines[0].id, text: '2026-12-24 09:30:36 [  OK  ] Started OpenSSH', tone: 'ok' },
    ]);
    // Either way: the start of a word can say less than the whole.
    expect(read('no error', 's found').lines[0].tone).toBeNull();
  });

  it('starts again on a reset, and never uses an id twice', () => {
    const before = read('a\nb\nlogin: ');
    const again = appendConsole(before, answer('c\nd', true));
    expect(textsOf(again)).toEqual(['c', 'd']);
    const used = before.lines.map((l) => l.id);
    expect(again.lines.filter((l) => used.includes(l.id))).toEqual([]);
    // A log emptied, then written: nothing on screen says which ids were used.
    const emptied = appendConsole(before, answer('', true));
    expect(emptied).toMatchObject({ lines: [], open: false });
    const written = appendConsole(emptied, answer('c'));
    expect(textsOf(written)).toEqual(['c']);
    expect(used).not.toContain(written.lines[0].id);
  });

  it('keeps the newest lines, each under its id', () => {
    const numbered = (from: number, to: number) =>
      Array.from({ length: to - from }, (_, i) => `line ${from + i}\n`).join('');
    const before = read(numbered(0, 4_900));
    const now = appendConsole(before, answer(numbered(4_900, 5_200)));
    expect(now.lines).toHaveLength(CONSOLE_LINES_MAX);
    expect(now.lines[0].text).toBe('line 200');
    expect(now.lines.at(-1)!.text).toBe('line 5199');
    expect(now.lines.slice(0, 4_700)).toEqual(before.lines.slice(200));
    expect(new Set(now.lines.map((l) => l.id)).size).toBe(CONSOLE_LINES_MAX);
    // A first answer can hold more too.
    expect(read(numbered(0, 5_200)).lines[0].text).toBe('line 200');
  });

  it('gives the same lines when nothing was written', () => {
    const before = read('a\nlogin: ');
    expect(appendConsole(before, answer('')).lines).toBe(before.lines);
  });

  it('changes neither the text it had nor the answer', () => {
    const before = read('a\nabc');
    const next = answer('def\ng');
    const copies = structuredClone({ before, next });
    appendConsole(before, next);
    expect({ before, next }).toEqual(copies);
  });
});
