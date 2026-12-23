// The requests to one side, the real packs or the lab, and what each gave.
import { END, markOf } from './audit.ts';
import { parseSeries } from './compare.ts';
import type { Seen, Side } from './seen.ts';

export interface Step {
  method: string;
  /** After /webui/supervision. */
  path: (host: string) => string;
  /** null: no login. jdoe by default. */
  user?: 'alice' | 'jdoe' | 'akim' | null;
  password?: string;
  /** Sent as it is when a string. */
  json?: unknown;
  form?: string;
  headers?: Record<string, string>;
  status: number;
  /** Of an accepted probe: follow the job, and record its end. */
  follow?: true;
}

/** A host as GET /api/hosts lists it. */
interface HostEntry {
  host: string;
  state: string;
  latched: boolean;
  maintenance: boolean;
  last_probe: string | null;
}
interface Event {
  number: number;
  kind: string;
}
interface Job {
  state: string;
  message: string;
}
interface Answer {
  status: number;
  headers: Record<string, string>;
  body: unknown;
}

/** The headers that are compared. The others say when and by what the answer was made. */
const HEADERS = ['content-type', 'www-authenticate', 'allow', 'location', 'cache-control'];
const WRITES = ['POST', 'PUT', 'PATCH', 'DELETE'];
/** What is kept of a page or a style sheet: its text is not compared. */
const PAGE_MAX = 200;
const REQUEST_MS = 20_000;
const JOB_MS = 30_000;

const HOSTS: Step = { method: 'GET', path: () => '/api/hosts', status: 200 };
const PROBE: Step = {
  method: 'POST',
  path: (host) => `/api/hosts/${host}/probe`,
  json: {},
  status: 202,
};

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
  /** Per host, the number of the last event that `forgetEvents` saw. */
  readonly #forgotten = new Map<string, number>();
  readonly #urls: { base: string; exporter: string };

  constructor(side: Side, urls: { base: string; exporter: string }) {
    this.side = side;
    this.#urls = urls;
  }

  async #ask(host: string, step: Step): Promise<Answer> {
    const { user = 'jdoe' } = step;
    const headers: Record<string, string> = { ...step.headers };
    if (user !== null) {
      const login = `${user}:${step.password ?? `${user}-lab`}`;
      headers.Authorization = `Basic ${Buffer.from(login).toString('base64')}`;
    }
    let body: string | undefined;
    if (step.form !== undefined) {
      body = step.form;
      headers['Content-Type'] = 'application/x-www-form-urlencoded';
    } else if (step.json !== undefined) {
      body = typeof step.json === 'string' ? step.json : JSON.stringify(step.json);
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(this.#urls.base + step.path(host), {
      method: step.method,
      headers,
      body,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_MS),
    });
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

  /** An answer that must have the step's status. */
  async #get(host: string, step: Step): Promise<unknown> {
    const { status, body } = await this.#ask(host, step);
    if (status !== step.status) {
      throw new Error(
        `${step.method} ${step.path(host)}: ${status}, ${step.status} expected: ${JSON.stringify(body)}`
      );
    }
    return body;
  }

  /** A form that both sides refuse with an AUDIT line: it marks their logs. */
  async #mark(host: string, job: string): Promise<void> {
    const headers = { 'X-BlueBanquise-Job': job };
    await this.#get(host, { ...PROBE, json: undefined, form: 'mark=1', headers, status: 415 });
  }

  /** Follows a job to its end. */
  async #end(host: string, job: string): Promise<Job> {
    let last: Job = { state: 'running', message: '' };
    await until(
      `the end of the job ${job} on ${host}`,
      async () => {
        const step: Step = { method: 'GET', path: () => `/api/jobs/${job}`, status: 200 };
        last = (await this.#get(host, step)) as Job;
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
      if (write) await this.#mark(host, markOf(caseName));
      const answer = await this.#ask(host, step);
      this.seen.push({ case: caseName, part: 'answer', host, ...answer });
      if (step.follow && answer.status === step.status) {
        const { job } = answer.body as { job: string };
        const body = await this.#end(host, job);
        this.seen.push({ case: caseName, part: 'job', host, body });
      }
      if (write) await this.#mark(host, END);
    } catch (error) {
      throw new Error(`${caseName}: ${reasonOf(error)}`, { cause: error });
    }
  }

  /** For `prepare`: records nothing, and rejects when the status is not `step.status`. */
  async write(host: string, step: Step): Promise<void> {
    await this.#get(host, step);
  }

  /** For `prepare`: asks for a probe and waits for its end. Records nothing. */
  async probe(host: string): Promise<{ state: string; message: string }> {
    const { job } = (await this.#get(host, PROBE)) as { job: string };
    return this.#end(host, job);
  }

  /** For `prepare`: the hosts, as the pack lists them. */
  async hosts(): Promise<HostEntry[]> {
    return ((await this.#get('', HOSTS)) as { hosts: HostEntry[] }).hosts;
  }

  async #allEvents(host: string): Promise<Event[]> {
    const step: Step = { ...HOSTS, path: (name) => `/api/hosts/${name}/events` };
    return ((await this.#get(host, step)) as { events: Event[] }).events;
  }

  /** The events of a host, those after its mark when `forgetEvents` set one. */
  async events(host: string): Promise<Event[]> {
    const last = this.#forgotten.get(host) ?? 0;
    return (await this.#allEvents(host)).filter((event) => event.number > last);
  }

  /** From now on, `events` gives only those after the last one the host has. */
  async forgetEvents(host: string): Promise<void> {
    const numbers = (await this.#allEvents(host)).map((event) => event.number);
    this.#forgotten.set(host, Math.max(0, ...numbers));
  }

  /** Drops every mark of `forgetEvents`. */
  rememberEvents(): void {
    this.#forgotten.clear();
  }

  /**
   * Records the host's answers under `<situation>/host`, `events`, `summary`, `hosts` and `exporter`,
   * or its events alone. In a list of hosts, only its own entry is kept: the lab has 488.
   */
  async read(situation: string, host: string, only?: 'events'): Promise<void> {
    const events = async () => {
      const body = await this.events(host);
      this.seen.push({ case: `${situation}/events`, part: 'events', host, body });
    };
    if (only === 'events') return events();

    await this.run(`${situation}/host`, host, { ...HOSTS, path: (name) => `/api/hosts/${name}` });
    await events();
    // The widget of the summary is what a viewer reads.
    await this.run(`${situation}/summary`, host, {
      ...HOSTS,
      path: () => '/api/summary',
      user: 'akim',
    });
    this.#keepHost(host);
    await this.run(`${situation}/hosts`, host, HOSTS);
    this.#keepHost(host);
    const res = await fetch(this.#urls.exporter, { signal: AbortSignal.timeout(REQUEST_MS) });
    const body = parseSeries(await res.text(), host);
    this.seen.push({ case: `${situation}/exporter`, part: 'series', host, body });
  }

  /** Leaves out the other hosts of the last answer. */
  #keepHost(host: string): void {
    const { body } = this.seen.at(-1)!;
    if (typeof body !== 'object' || body === null || !('hosts' in body)) return;
    const { hosts } = body;
    body.hosts = Array.isArray(hosts)
      ? (hosts as HostEntry[]).filter((entry) => entry.host === host)
      : Object.fromEntries(Object.entries(hosts as object).filter(([name]) => name === host));
  }
}
