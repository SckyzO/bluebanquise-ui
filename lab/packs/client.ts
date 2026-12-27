// The requests to a pack on one side, the real packs or the lab, and what each gave.
import { END, markOf } from './audit.ts';
import type { Seen, Side } from './seen.ts';

export interface Step {
  method: string;
  /**
   * After the address of the pack. `seen`: what this side has given so far, for the id of a job or
   * the offset of a console.
   */
  path: (host: string, seen: readonly Seen[]) => string;
  /** null: no login. jdoe by default. `logout` is the name that the packs' Log out button sends. */
  user?: 'alice' | 'jdoe' | 'akim' | 'logout' | null;
  password?: string;
  /** Sent as it is when a string. */
  json?: unknown;
  /** The body, when it names the host. */
  jsonOf?: (host: string) => unknown;
  form?: string;
  headers?: Record<string, string>;
  status: number;
  /** Of an accepted write that starts a job: follow the job, and record its end. */
  follow?: true;
  /**
   * What is recorded of the body, when the answer has the case's status. Another answer is recorded
   * whole.
   */
  keep?: (body: unknown, host: string) => unknown;
}

/** A job, as GET /api/jobs/<job> gives it. */
export interface Job {
  state: string;
  message: string;
}
interface Answer {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

// Never mg1, which is the packs on one network and the site on the other.
export const WEBUI: Record<Side, string> = {
  real: 'http://packs/webui',
  lab: 'http://apache/webui',
};
export const EXPORTER: Record<Side, string> = {
  real: 'http://packs:9810/metrics',
  lab: 'http://site:9810/metrics',
};

/** The headers that are compared. The others say when and by what the answer was made. */
const HEADERS = ['content-type', 'www-authenticate', 'allow', 'location', 'cache-control'];
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
/** What is kept of a page or a style sheet: its text is not compared. */
const PAGE_MAX = 200;
export const REQUEST_MS = 20_000;
const JOB_MS = 30_000;

/** Polls `check` until it is true, and rejects after `ms` with what it waited for. */
export async function until(what: string, check: () => Promise<boolean>, ms: number) {
  const deadline = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > deadline) throw new Error(`waited ${ms / 1000} s for ${what}`);
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** Why a request got no answer: fetch puts the reason in the cause. */
function reasonOf(error: unknown): string {
  const { message, cause } = error as Error;
  return cause instanceof Error
    ? `${message}, ${cause.message || String((cause as { code?: string }).code)}`
    : message;
}

export class Client {
  readonly side: Side;
  readonly seen: Seen[] = [];
  readonly #base: string;

  /** `base` is the address of the pack, with no slash at the end. */
  constructor(side: Side, base: string) {
    this.side = side;
    this.#base = base;
  }

  async #fetch(host: string, step: Step): Promise<Response> {
    const { user = 'jdoe' } = step;
    const json = step.jsonOf ? step.jsonOf(host) : step.json;
    const headers: Record<string, string> = { ...step.headers };
    if (user !== null) {
      const login = `${user}:${step.password ?? `${user}-lab`}`;
      headers.Authorization = `Basic ${Buffer.from(login).toString('base64')}`;
    }
    let body: string | undefined;
    if (step.form !== undefined) {
      body = step.form;
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (json !== undefined) {
      body = typeof json === 'string' ? json : JSON.stringify(json);
      headers['Content-Type'] = 'application/json';
    }
    return fetch(this.#base + step.path(host, this.seen), {
      method: step.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_MS),
    });
  }

  async #ask(host: string, step: Step): Promise<Answer> {
    const res = await this.#fetch(host, step);
    const text = await res.text();
    const kept = HEADERS.flatMap((name) => {
      const value = res.headers.get(name);
      return value === null ? [] : [[name, value]];
    });
    const isJson = (res.headers.get('content-type') ?? '').startsWith('application/json');
    return {
      status: res.status,
      headers: Object.fromEntries(kept) as Record<string, string>,
      body: isJson && text !== '' ? (JSON.parse(text) as unknown) : text.slice(0, PAGE_MAX),
    };
  }

  /** An answer that must have the step's status. Records nothing. */
  async get(host: string, step: Step): Promise<unknown> {
    const { status, body } = await this.#ask(host, step);
    if (status !== step.status) {
      throw new Error(
        `${step.method} ${step.path(host, this.seen)}: ${status}, ${step.status} expected: ${JSON.stringify(body)}`
      );
    }
    return body;
  }

  /** A page or a script, whole: an answer keeps the start only. Records nothing. */
  async text(path: string): Promise<string> {
    const res = await this.#fetch('', { method: 'GET', path: () => path, status: 200 });
    if (res.status !== 200) throw new Error(`GET ${path}: ${res.status}, 200 expected`);
    return res.text();
  }

  /** A form that both sides refuse with an AUDIT line: it marks their logs. */
  async #mark(job: string): Promise<void> {
    await this.get('', {
      method: 'POST',
      // No pack has this path: the form is refused before that shows.
      path: () => '/api/mark',
      form: 'mark=1',
      headers: { 'X-BlueBanquise-Job': job },
      status: 415,
    });
  }

  /** Follows a job to its end. Records nothing. */
  async end(host: string, job: string): Promise<Job> {
    let last: Job = { state: 'running', message: '' };
    await until(
      `the end of the job ${job} on ${host}`,
      async () => {
        const step: Step = { method: 'GET', path: () => `/api/jobs/${job}`, status: 200 };
        last = (await this.get(host, step)) as Job;
        return last.state !== 'running';
      },
      JOB_MS
    );
    return last;
  }

  /** Records the answer. Around a write, sends the case's mark, then `END` once its job is over. */
  async run(caseName: string, host: string, step: Step): Promise<void> {
    const write = WRITES.includes(step.method);
    try {
      if (write) await this.#mark(markOf(caseName));
      const answer = await this.#ask(host, step);
      const accepted = answer.status === step.status;
      const kept = accepted && step.keep ? step.keep(answer.body, host) : answer.body;
      this.seen.push({ case: caseName, part: 'answer', host, ...answer, body: kept });
      if (step.follow && accepted) {
        const { job } = answer.body as { job: string };
        const body = await this.end(host, job);
        this.seen.push({ case: caseName, part: 'job', host, body });
      }
      if (write) await this.#mark(END);
    } catch (error) {
      throw new Error(`${caseName}: ${reasonOf(error)}`, { cause: error });
    }
  }

  /** For `prepare`: records nothing, and rejects when the status is not `step.status`. */
  async write(host: string, step: Step): Promise<void> {
    await this.get(host, step);
  }
}
