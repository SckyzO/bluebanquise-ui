import { readFile, stat } from 'node:fs/promises';
import { validateHeaderValue } from 'node:http';
import type { SlurmrestdSettings } from '../settings';
import {
  askTool,
  BrokenAnswer,
  errorCode,
  failed,
  NO_ANSWER,
  REFUSED,
  TOO_SLOW,
  type RelayAnswer,
} from './relay';

/** How long an answer serves every reader, from the moment it is whole. */
export const SLURM_SHARE_MS = 15_000;

const TOKEN_HEADER = 'X-SLURM-USER-TOKEN';

/**
 * How long a request waits for the token file. A healthy one takes milliseconds, and under a second
 * in line behind 32 password checks at once. slurmrestd has its 30 s after that, so a reader has an
 * answer in 33 s at most.
 */
export const TOKEN_TIMEOUT_MS = 3_000;

/** Why the token file gives no token. The message is what the log says of it. */
class TokenFileError extends Error {}

/**
 * The token, read again when its file changes: it lives 30 minutes by default.
 *
 * A file on a mount that stopped answering holds one of Node's four threads until it comes back,
 * and nothing can take the thread back: the limit frees the reader only. The password checks need
 * those threads, so there is one read at a time, and whoever asks meanwhile waits for that one.
 */
function createTokenReader(path: string, timeoutMs: number): () => Promise<string> {
  let last: { stamp: string; token: string } | null = null;
  let reading: Promise<string> | null = null;

  async function read(): Promise<string> {
    const file = await stat(path, { bigint: true });
    // Opening a FIFO to read it waits for a writer, for ever, and holds the process at its stop.
    if (!file.isFile()) throw new TokenFileError('it is not a regular file');
    // ctime as well: a renewed token has the same size, and a copy can keep the mtime.
    const stamp = `${file.mtimeNs} ${file.ctimeNs} ${file.size}`;
    if (last?.stamp !== stamp) last = { stamp, token: (await readFile(path, 'utf8')).trim() };
    return last.token;
  }

  return async () => {
    reading ??= read().finally(() => (reading = null));
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_, reject) => {
      const why = `it was not read in ${timeoutMs / 1000} s`;
      timer = setTimeout(() => reject(new TokenFileError(why)), timeoutMs);
    });
    try {
      return await Promise.race([reading, late]);
    } finally {
      clearTimeout(timer);
    }
  };
}

/** Why a token cannot be sent, or null. Never quotes it. */
function tokenFault(token: string): string | null {
  if (token === '') return 'it is empty';
  try {
    validateHeaderValue(TOKEN_HEADER, token);
    return null;
  } catch {
    return 'it holds a character no header can carry';
  }
}

/**
 * Slurm's jobs, asked once for every reader. The function never rejects, and it takes no signal: a
 * reader who leaves does not stop the request the others wait for. Only the server's stop does.
 */
export function createSlurmJobs(deps: {
  settings: SlurmrestdSettings;
  fetch: typeof fetch;
  /** Milliseconds of a clock that never goes back. */
  now(): number;
  timeoutMs: number;
  tokenTimeoutMs: number;
  /** The server's stop: a silent slurmrestd must not hold the process. */
  stop: AbortSignal;
  log(line: string): void;
}): () => Promise<RelayAnswer> {
  const { settings, now, stop, log } = deps;
  const { url, version, user, tokenFile } = settings;
  const readToken = createTokenReader(tokenFile, deps.tokenTimeoutMs);
  let kept: { answer: RelayAnswer; at: number } | null = null;
  let asking: Promise<RelayAnswer> | null = null;

  function refuseToken(why: string): RelayAnswer {
    log(`Can not use slurmrestd's token file ${tokenFile}: ${why}`);
    return failed('slurmrestd', 502, REFUSED);
  }

  async function ask(): Promise<RelayAnswer> {
    let token: string;
    try {
      token = await readToken();
    } catch (error) {
      return refuseToken(error instanceof TokenFileError ? error.message : errorCode(error));
    }
    const fault = tokenFault(token);
    if (fault !== null) return refuseToken(fault);

    const answer = await askTool('slurmrestd', `${url}/slurm/${version}/jobs`, deps, {
      headers: { 'X-SLURM-USER-NAME': user, [TOKEN_HEADER]: token },
      reader: stop,
    });
    if (Buffer.isBuffer(answer.body)) return answer;
    try {
      // Whole before anyone gets it: several readers cannot share a stream.
      return { ...answer, body: Buffer.from(await new Response(answer.body).arrayBuffer()) };
    } catch (error) {
      // The server stops: the tool did not fail.
      if (stop.aborted) return failed('slurmrestd', 502, NO_ANSWER);
      const broken = error instanceof BrokenAnswer ? error : null;
      log(broken?.message ?? `slurmrestd's answer could not be read: ${errorCode(error)}`);
      return broken?.late
        ? failed('slurmrestd', 504, TOO_SLOW)
        : failed('slurmrestd', 502, NO_ANSWER);
    }
  }

  async function askAndKeep(): Promise<RelayAnswer> {
    const answer = await ask();
    // A failure is not kept, whether it is the tool's or the relay's: the next reader asks again.
    kept = answer.status < 400 ? { answer, at: now() } : null;
    return answer;
  }

  return async () => {
    if (kept && now() - kept.at <= SLURM_SHARE_MS) return kept.answer;
    asking ??= askAndKeep().finally(() => (asking = null));
    return asking;
  };
}
