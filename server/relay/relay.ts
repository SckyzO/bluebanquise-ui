import type { ServerResponse } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';
import { readsText } from '../../src/store/roles';
import type { Level } from '../auth/users';
import { SECURITY_HEADERS } from '../http/headers';
import type { ToolSettings } from '../settings';
import { TOOL_NAMES, type Tool } from './paths';
import { cutSilences } from './silences';
import { UnreadableAnswer } from './unreadable';

export type RelayAnswer = {
  status: number;
  type: string;
  body: ReadableStream<Uint8Array> | Buffer;
};

/** How long a tool has for its whole answer, body included. */
export const RELAY_TIMEOUT_MS = 30_000;
export const TOO_SLOW = 'took more than 30 seconds';
export const NO_ANSWER = 'does not answer';
export const REFUSED = "refused BBUI's request";
const CANNOT_READ = 'gave an answer BBUI cannot read';

/** An answer that stopped after its headers. The message is the log line. */
export class BrokenAnswer extends Error {
  constructor(
    message: string,
    /** Whether its time was up. */
    readonly late: boolean
  ) {
    super(message);
  }
}

/** An answer of the relay's own. `what` follows the tool's name. */
export function failed(tool: Tool, status: 500 | 502 | 504 | 404, what: string): RelayAnswer {
  const body = Buffer.from(JSON.stringify({ error: `${TOOL_NAMES[tool]} ${what}` }));
  return { status, type: 'application/json', body };
}

/**
 * The answer to one that BBUI cannot read. A 500, since the tool did answer: the pages read a 502 as
 * a tool that does not.
 */
export const unreadable = (tool: Tool): RelayAnswer => failed(tool, 500, CANNOT_READ);

/** The code of a failed fetch, never its message: a message may quote the tool's address. */
export function errorCode(error: unknown): string {
  const cause = error instanceof Error ? (error.cause ?? error) : error;
  if (!(cause instanceof Error)) return 'unknown error';
  const { code } = cause as NodeJS.ErrnoException;
  // A DOMException has a number there: an abort's name says more than its 20.
  return typeof code === 'string' ? code : cause.name;
}

const passes = (status: number) =>
  (status >= 200 && status < 300) ||
  [400, 404, 422, 429].includes(status) ||
  (status >= 500 && status < 600);

/**
 * One request to a tool. It stops when the reader leaves or when its time is up, and `end` must be
 * called once nothing is left to stop.
 */
function createDeadline(timeoutMs: number, reader?: AbortSignal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  let late = false;
  const timer = setTimeout(() => {
    late = true;
    stop();
  }, timeoutMs);
  if (reader?.aborted) stop();
  else reader?.addEventListener('abort', stop, { once: true });
  return {
    signal: controller.signal,
    late: () => late,
    end() {
      clearTimeout(timer);
      reader?.removeEventListener('abort', stop);
    },
  };
}
type Deadline = ReturnType<typeof createDeadline>;

/** The tool's body, which ends its deadline with itself and says why it broke off. */
function watchBody(
  name: string,
  source: ReadableStream<Uint8Array>,
  deadline: Deadline
): ReadableStream<Uint8Array> {
  const reader = source.getReader();
  let cut = () => {};
  const end = () => {
    deadline.signal.removeEventListener('abort', cut);
    deadline.end();
  };
  return new ReadableStream<Uint8Array>({
    start(out) {
      // Not left to `pull`: nothing calls it while the reader does not read.
      cut = () => {
        end();
        const late = new BrokenAnswer(`${name}'s answer was cut after 30 seconds`, true);
        out.error(deadline.late() ? late : deadline.signal.reason);
      };
      if (deadline.signal.aborted) cut();
      else deadline.signal.addEventListener('abort', cut);
    },
    async pull(out) {
      let chunk;
      try {
        chunk = await reader.read();
      } catch (error) {
        end();
        throw new BrokenAnswer(`${name} broke off its answer: ${errorCode(error)}`, false);
      }
      // `cut` has failed the stream while this read was pending.
      if (deadline.signal.aborted) return;
      if (chunk.done) {
        end();
        out.close();
      } else {
        out.enqueue(chunk.value);
      }
    },
    cancel(reason) {
      end();
      return reader.cancel(reason);
    },
  });
}

type AskDeps = { fetch: typeof fetch; timeoutMs: number; log(line: string): void };

/**
 * One request to a tool. Never rejects: a failure is an answer, with its log line. The body of the
 * tool's own answer may still break off, with a `BrokenAnswer`.
 */
export async function askTool(
  tool: Tool,
  url: string,
  { fetch, timeoutMs, log }: AskDeps,
  /** `reader` stops the request when it aborts. */
  { headers, reader }: { headers?: Record<string, string>; reader?: AbortSignal }
): Promise<RelayAnswer> {
  const name = TOOL_NAMES[tool];
  const deadline = createDeadline(timeoutMs, reader);
  let response: Response;
  try {
    response = await fetch(url, {
      // Followed, a redirect would take the request, and its token, to an address nobody configured.
      redirect: 'manual',
      headers: {
        Accept: 'application/json',
        // Left alone, fetch asks for gzip and decompresses it on Node's four threads, piece by piece,
        // each piece in line behind the password checks: a burst of logins would hold every read.
        'Accept-Encoding': 'identity',
        ...headers,
      },
      signal: deadline.signal,
    });
  } catch (error) {
    deadline.end();
    if (deadline.late()) {
      log(`${name} ${TOO_SLOW}`);
      return failed(tool, 504, TOO_SLOW);
    }
    // When the reader left, this answer goes nowhere.
    if (!reader?.aborted) log(`${name} ${NO_ANSWER}: ${errorCode(error)}`);
    return failed(tool, 502, NO_ANSWER);
  }

  const { status, body } = response;
  if (!passes(status)) {
    deadline.end();
    // Left unread, the body would hold its connection. One that is already broken holds nothing.
    body?.cancel().catch(() => {});
    const refused = status === 401 || status === 403;
    const what = refused ? REFUSED : `gave an unexpected answer (${status})`;
    log(`${name} ${what}${refused ? ` (${status})` : ''}`);
    return failed(tool, 502, what);
  }
  const type = response.headers.get('content-type') || 'application/json';
  if (body === null) {
    deadline.end();
    return { status, type, body: Buffer.alloc(0) };
  }
  return { status, type, body: watchBody(name, body, deadline) };
}

/**
 * What `cut` keeps of a tool's good answer, or the answer that says why there is none, with its log
 * line. Never rejects.
 */
export async function cutAnswer(
  tool: Tool,
  { body }: RelayAnswer,
  cut: (body: AsyncIterable<Uint8Array> | Uint8Array[]) => Promise<Buffer>,
  /** `stop` is the signal that stopped the request, if anything did: the tool did not fail then. */
  { stop, log }: { stop: AbortSignal; log(line: string): void },
  cannotRead: RelayAnswer = unreadable(tool)
): Promise<RelayAnswer> {
  try {
    const kept = await cut(Buffer.isBuffer(body) ? [body] : body);
    return { status: 200, type: 'application/json', body: kept };
  } catch (error) {
    if (stop.aborted) return failed(tool, 502, NO_ANSWER);
    if (error instanceof BrokenAnswer) {
      log(error.message);
      return error.late ? failed(tool, 504, TOO_SLOW) : failed(tool, 502, NO_ANSWER);
    }
    // The message of a JSON error quotes the answer: its name alone goes to the log.
    const why = error instanceof UnreadableAnswer ? error.message : errorCode(error);
    log(`${TOOL_NAMES[tool]} ${CANNOT_READ}: ${why}`);
    return cannotRead;
  }
}

/**
 * Asks a tool for a path of the list (`relayRoute`). `query` is the request's, without its question
 * mark, and `reader` the level of who asks. Nothing else of the reader's request comes in here, so
 * its login cannot reach a tool. Who reads no text gets the silences without their comment and their
 * author.
 */
export function createRelay(
  deps: AskDeps & {
    tools: ToolSettings;
    /** null when slurmrestd is not configured. */
    slurmJobs: (() => Promise<RelayAnswer>) | null;
  }
): (
  route: { tool: Tool; path: string; reader: Level },
  query: string,
  signal: AbortSignal
) => Promise<RelayAnswer> {
  const { tools, slurmJobs } = deps;

  return async ({ tool, path, reader }, query, signal) => {
    if (tool === 'slurmrestd') {
      // The answer is shared: a reader who leaves does not stop it for the others.
      return slurmJobs ? slurmJobs() : failed(tool, 404, 'is not configured');
    }
    const base = tools[tool];
    if (base === null) return failed(tool, 404, 'is not configured');
    const url = `${base}/${path}${query && `?${query}`}`;
    const answer = await askTool(tool, url, deps, { reader: signal });
    if (tool !== 'alertmanager' || path !== 'api/v2/silences' || readsText(reader)) return answer;
    // An error of Alertmanager's holds no silence.
    if (answer.status >= 400) return answer;
    return cutAnswer(tool, answer, cutSilences, { stop: signal, log: deps.log });
  };
}

/** What sending gives when the reader leaves: during the body, before it, and through the signal. */
const READER_LEFT = ['ERR_STREAM_PREMATURE_CLOSE', 'ERR_STREAM_UNABLE_TO_PIPE', 'AbortError'];

/** Sends the answer with the server's headers. A body that breaks off cuts the connection. */
export async function sendRelay(
  res: ServerResponse,
  answer: RelayAnswer,
  log: (line: string) => void
): Promise<void> {
  const { status, type, body } = answer;
  res.statusCode = status;
  // Not the tool's length: one that compresses all the same has its body decompressed by fetch.
  const headers = { ...SECURITY_HEADERS, 'Cache-Control': 'no-store', 'Content-Type': type };
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  if (Buffer.isBuffer(body)) {
    res.end(body);
    return;
  }
  const source = Readable.fromWeb(body as NodeReadableStream<Uint8Array>);
  try {
    await pipeline(source, res);
  } catch (error) {
    // A reader who left before the first byte: pipeline refuses to start, and leaves the body open.
    source.destroy();
    // The pipeline has cut the connection.
    if (error instanceof BrokenAnswer) log(error.message);
    else if (!READER_LEFT.includes(errorCode(error))) {
      log(`A relayed answer was cut: ${errorCode(error)}`);
    }
  }
}
