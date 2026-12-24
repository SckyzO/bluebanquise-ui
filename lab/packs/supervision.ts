// What Supervision's cases ask of the pack besides one request: probes, events, and the answers about
// a host.
import { Client, REQUEST_MS, type Job, type Step } from './client.ts';
import { parseSeries } from './compare.ts';
import type { Side } from './seen.ts';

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

const HOSTS: Step = { method: 'GET', path: () => '/api/hosts', status: 200 };
const PROBE: Step = {
  method: 'POST',
  path: (host) => `/api/hosts/${host}/probe`,
  json: {},
  status: 202,
};

export class SupervisionClient extends Client {
  /** Per host, the number of the last event that `forgetEvents` saw. */
  readonly #forgotten = new Map<string, number>();
  readonly #exporter: string;

  /** `exporter` is the address of the pack's metrics. */
  constructor(side: Side, base: string, exporter: string) {
    super(side, base);
    this.#exporter = exporter;
  }

  /** For `prepare`: asks for a probe and waits for its end. Records nothing. */
  async probe(host: string): Promise<Job> {
    const { job } = (await this.get(host, PROBE)) as { job: string };
    return this.end(host, job);
  }

  /** For `prepare`: the hosts, as the pack lists them. */
  async hosts(): Promise<HostEntry[]> {
    return ((await this.get('', HOSTS)) as { hosts: HostEntry[] }).hosts;
  }

  async #allEvents(host: string): Promise<Event[]> {
    const step: Step = { ...HOSTS, path: (name) => `/api/hosts/${name}/events` };
    return ((await this.get(host, step)) as { events: Event[] }).events;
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
    const res = await fetch(this.#exporter, { signal: AbortSignal.timeout(REQUEST_MS) });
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
