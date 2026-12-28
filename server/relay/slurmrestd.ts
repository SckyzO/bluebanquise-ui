import { readFile, stat } from 'node:fs/promises';
import { validateHeaderValue } from 'node:http';
import { JOB_FIELDS, jobListOf } from '../../src/data/normalize/slurmrestd';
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
 * How long a request waits for the token file. A healthy one takes milliseconds: the password checks
 * leave it a thread (../auth/login.ts). slurmrestd has its 30 s after that, so a reader has an answer
 * in 33 s at most.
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

const CANNOT_READ = 'gave an answer BBUI cannot read';
/**
 * A 500, since slurmrestd did answer: the pages read a 502 as a tool that does not. It is the one
 * failure that is kept: `askAndKeep` knows it by its identity.
 */
const UNREADABLE = failed('slurmrestd', 500, CANNOT_READ);

/** Why an answer cannot be read. The message goes to the log: it holds nothing of the answer. */
class UnreadableAnswer extends Error {}

type JobField = keyof typeof JOB_FIELDS;
const FIELDS = Object.keys(JOB_FIELDS) as JobField[];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** One of slurmrestd's number objects, with its three keys alone, or null when it is not one. */
function numberOf(value: unknown): object | null {
  if (!isObject(value)) return null;
  const { set, infinite, number } = value;
  const isFlag = (flag: unknown) => flag === undefined || typeof flag === 'boolean';
  if (!isFlag(set) || !isFlag(infinite)) return null;
  return number === undefined || typeof number === 'number' ? { set, infinite, number } : null;
}

/**
 * A field as the pages read it, which check nothing. Every field is optional in slurmrestd's schema:
 * one left out reads as Slurm writes one it has no value for. One of another type is not a job BBUI
 * knows.
 */
function fieldOf(job: Record<string, unknown>, field: JobField): unknown {
  const value = job[field];
  switch (field) {
    case 'job_id':
      if (typeof value === 'number') return value;
      break;
    case 'job_state':
      if (
        Array.isArray(value) &&
        value.length > 0 &&
        value.every((state) => typeof state === 'string')
      ) {
        return value;
      }
      break;
    case 'cpus':
    case 'start_time':
    case 'submit_time': {
      if (value === undefined || value === null) return { set: false };
      const number = numberOf(value);
      if (number !== null) return number;
      break;
    }
    default:
      if (value === undefined || value === null) return '';
      if (typeof value === 'string') return value;
  }
  throw new UnreadableAnswer(`${field} of a job`);
}

/** A running or pending job in JSON, with the fields the pages read; null for one that is over. */
function cutJob(job: unknown): string | null {
  if (!isObject(job)) throw new UnreadableAnswer('a job is not an object');
  if (jobListOf(fieldOf(job, 'job_state') as string[]) === null) return null;
  return JSON.stringify(Object.fromEntries(FIELDS.map((field) => [field, fieldOf(job, field)])));
}

/**
 * The running and pending jobs of slurmrestd's answer, with the fields the pages read. A job has
 * about 170, its working directory and its command line among them. Throws when any of it cannot be
 * read: half a list would look whole.
 *
 * The answer is never held whole, and the server serves others between two chunks. An object or a
 * list two levels down, as a job is, is parsed alone once it has come, and `{"at":n}` takes its
 * place. What that leaves is parsed at the end, so the answer is as checked as in one piece. One
 * that is refused waits for the end: only then is it known to be in `jobs`.
 */
async function cutJobs(body: AsyncIterable<Uint8Array> | Uint8Array[]): Promise<Buffer> {
  const decoder = new TextDecoder();
  /** What `n` stands for: `cutJob`'s answer, or why it gave none, in case it was a job. */
  const cuts: (string | null | UnreadableAnswer)[] = [];
  let rest = '';
  /** The start of what is being read two levels down, from the chunks before. */
  let start = '';
  let depth = 0;
  let isInText = false;
  let isEscaped = false;

  function cut(json: string): string {
    const value: unknown = JSON.parse(json);
    try {
      cuts.push(cutJob(value));
    } catch (error) {
      if (!(error instanceof UnreadableAnswer)) throw error;
      cuts.push(error);
    }
    return `{"at":${cuts.length - 1}}`;
  }

  for await (const bytes of body) {
    const text = decoder.decode(bytes, { stream: true });
    let from = 0;
    for (let at = 0; at < text.length; at++) {
      const char = text[at];
      if (isEscaped) {
        isEscaped = false;
      } else if (isInText) {
        if (char === '\\') isEscaped = true;
        else if (char === '"') isInText = false;
      } else if (char === '"') {
        isInText = true;
      } else if (char === '{' || char === '[') {
        if (depth === 2) {
          rest += text.slice(from, at);
          from = at;
        }
        depth += 1;
      } else if (char === '}' || char === ']') {
        depth -= 1;
        if (depth === 2) {
          rest += cut(start + text.slice(from, at + 1));
          start = '';
          from = at + 1;
        }
      }
    }
    if (depth > 2) start += text.slice(from);
    else rest += text.slice(from);
  }
  // One that stops inside a job is no JSON without it either: the lists around it are still open.
  const answer: unknown = JSON.parse(rest + decoder.decode());
  if (!isObject(answer)) throw new UnreadableAnswer('it is not an object');
  const { errors, jobs } = answer;
  if (errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0)) {
    throw new UnreadableAnswer('its errors are not empty');
  }
  if (!Array.isArray(jobs)) throw new UnreadableAnswer('it has no list of jobs');
  const kept: string[] = [];
  for (const job of jobs as unknown[]) {
    if (!isObject(job)) throw new UnreadableAnswer('a job is not an object');
    const found = cuts[job.at as number]!;
    if (found instanceof UnreadableAnswer) throw found;
    if (found !== null) kept.push(found);
  }
  return Buffer.from(`{"jobs":[${kept.join(',')}]}`);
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
    const { status, body } = answer;
    if (status >= 400) {
      // The relay's own.
      if (Buffer.isBuffer(body)) return answer;
      // slurmrestd's: its body may hold jobs, whole, written before what failed.
      body.cancel().catch(() => {});
      const what = `gave an unexpected answer (${status})`;
      log(`slurmrestd ${what}`);
      return { ...failed('slurmrestd', 502, what), status };
    }
    try {
      const jobs = await cutJobs(Buffer.isBuffer(body) ? [body] : body);
      return { status: 200, type: 'application/json', body: jobs };
    } catch (error) {
      // The server stops: the tool did not fail.
      if (stop.aborted) return failed('slurmrestd', 502, NO_ANSWER);
      if (error instanceof BrokenAnswer) {
        log(error.message);
        return error.late
          ? failed('slurmrestd', 504, TOO_SLOW)
          : failed('slurmrestd', 502, NO_ANSWER);
      }
      // The message of a JSON error quotes the answer: its name alone goes to the log.
      const why = error instanceof UnreadableAnswer ? error.message : errorCode(error);
      log(`slurmrestd ${CANNOT_READ}: ${why}`);
      return UNREADABLE;
    }
  }

  async function askAndKeep(): Promise<RelayAnswer> {
    const answer = await ask();
    // An answer BBUI cannot read is kept as a good one is: finding out takes a whole fetch and parse.
    // No other failure is, whether it is the tool's or the relay's: the next reader asks again.
    const keep = answer.status < 400 || answer === UNREADABLE;
    kept = keep ? { answer, at: now() } : null;
    return answer;
  }

  return async () => {
    if (kept && now() - kept.at <= SLURM_SHARE_MS) return kept.answer;
    asking ??= askAndKeep().finally(() => (asking = null));
    return asking;
  };
}
