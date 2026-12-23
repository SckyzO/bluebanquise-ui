import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';

// askHidden needs a real terminal: `script` (util-linux) gives a child process a pseudo-terminal,
// and Node runs terminal.ts as it is. The child says `<read>` once readline has handled a chunk of
// keys: its listener on stdin comes after readline's.
const CHILD = `
import { askHidden } from ${JSON.stringify(new URL('./terminal.ts', import.meta.url).href)};
const asked = askHidden('Password: ');
process.stdin.on('data', () => process.stdout.write('<read>'));
process.stdout.write('answer=' + JSON.stringify(await asked) + ';');
`;

let child: ChildProcessWithoutNullStreams | undefined;
let screen: string;

// The pseudo-terminal hangs up with `script`, which ends a child that still waits.
afterEach(() => void child?.kill('SIGKILL'));

async function prompt(): Promise<void> {
  screen = '';
  child = spawn('script', ['-qfec', 'exec node --input-type=module -e "$CHILD"', '/dev/null'], {
    env: { ...process.env, SHELL: '/bin/sh', CHILD },
  });
  child.stdout.on('data', (chunk: Buffer) => (screen += chunk.toString()));
  await shows('Password: ');
}

const shows = (text: string) => expect.poll(() => screen, { timeout: 4000 }).toContain(text);

/** Types the keys and waits until the child has read them. */
async function type(keys: string): Promise<void> {
  const reads = () => screen.split('<read>').length;
  const before = reads();
  child!.stdin.write(keys);
  await expect.poll(reads, { timeout: 4000 }).toBeGreaterThan(before);
}

// What the terminal showed, without the child's own marks.
const shown = () => screen.replaceAll('<read>', '').replaceAll('\r\n', '\n');

describe('askHidden', () => {
  it('gives what is typed and shows none of it', async () => {
    await prompt();
    await type('s3cret\r');
    await shows(';');
    expect(shown()).toBe('Password: \nanswer="s3cret";');
  });

  it('gives null on Ctrl-C', async () => {
    await prompt();
    await type('s3c\x03');
    await shows(';');
    expect(shown()).toBe('Password: \nanswer=null;');
  });

  // Node is PID 1 in the image, where a stop of its own is ignored: the prompt would go on with the
  // echo back on. The child here has no shell to stop it either, so it fares the same.
  it('goes on hidden after Ctrl-Z', async () => {
    await prompt();
    await type('abc');
    await type('\x1a');
    await type('SECRET\r');
    await shows(';');
    expect(shown()).toBe('Password: \nanswer="abcSECRET";');
  });
});
