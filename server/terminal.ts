import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';

/**
 * Asks on the terminal and shows nothing of what is typed. The prompt goes to stderr, so that
 * stdout can be kept in a file. Null when the person gives up, with Ctrl-C or Ctrl-D.
 */
export async function askHidden(prompt: string): Promise<string | null> {
  // readline echoes to its output, so it gets one that writes nothing.
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const reader = createInterface({ input: process.stdin, output: silent, terminal: true });
  const gaveUp = new AbortController();
  reader.on('SIGINT', () => gaveUp.abort());
  // Ctrl-Z does nothing at the prompt. Without a listener readline leaves raw mode to stop the
  // process, which PID 1 ignores: the prompt would go on with the echo on.
  reader.on('SIGTSTP', () => {});
  reader.on('close', () => gaveUp.abort());
  process.stderr.write(prompt);
  try {
    return await reader.question('', { signal: gaveUp.signal });
  } catch (error) {
    if (gaveUp.signal.aborted) return null;
    throw error;
  } finally {
    reader.close();
    // The Enter that was typed was not shown either.
    process.stderr.write('\n');
  }
}
