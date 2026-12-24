import { describe, expect, it } from 'vitest';
import type { OperationConsole } from '../wire';
import { fromConsole } from './console';

const answer = (text: string): OperationConsole => ({
  offset: text.length,
  inode: 7,
  reset: true,
  text,
});

describe('fromConsole', () => {
  it('gives one line per line of the log, the last one as it is when it is not finished', () => {
    const lines = fromConsole(answer('Rocky Linux 9.6\n\nc001 login: '));
    expect(lines.map((l) => l.text)).toEqual(['Rocky Linux 9.6', '', 'c001 login: ']);
  });

  it('does not make a line of the end of the last new line', () => {
    expect(fromConsole(answer('a\nb\n')).map((l) => l.text)).toEqual(['a', 'b']);
  });

  it('gives no line for an empty log', () => {
    expect(fromConsole(answer(''))).toEqual([]);
  });

  it('tells the conman notes, the units that started, and the errors', () => {
    const tones = fromConsole(
      answer(
        [
          '<ConMan> Console [c001] connected to "ssh.exp" (pid 1106).',
          '[  OK  ] Started OpenSSH server daemon.',
          '[10834.551902] EXT4-fs error (device nvme0n1p3): reading directory lblock 0',
          '[    2.418233] mlx5_core 0000:a1:00.0: firmware version: 28.43.1014',
          '[FAILED] Failed to start Slurm node daemon.',
        ].join('\n')
      )
    ).map((l) => l.tone);
    expect(tones).toEqual(['dim', 'ok', 'err', null, 'err']);
  });

  it('looks past the date conman puts in front of a line, and keeps it in the text', () => {
    const expected = [
      { text: '<ConMan> Console [c001] log opened at 2026-12-24 09:30:33 UTC.', tone: 'dim' },
      { text: '2026-12-24 09:30:33 c001 login: ', tone: null },
      { text: '2026-12-24 09:30:36 [  OK  ] Started OpenSSH', tone: 'ok' },
      { text: '2026-12-24 09:30:37 [FAILED] Failed to start Slurm node daemon.', tone: 'err' },
    ];
    expect(fromConsole(answer(expected.map((l) => l.text).join('\n')))).toEqual(expected);
  });
});
