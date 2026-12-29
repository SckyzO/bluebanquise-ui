// The hosts a write may name: the federator's list, read with the writer's login.
import type { FederatorHosts } from '../../src/data/wire';
import { CHECK_URL, failureLine } from '../packsFailure';

const KEPT_MS = 10 * 60_000;
const BETWEEN_READS_MS = 30_000;
const TIMEOUT_MS = 5000;

const NOT_A_LIST = `the packs did not answer with a host list${CHECK_URL}`;

/** The line of an answer other than 200. */
function refusalLine(status: number): string {
  const line = `the packs answered ${status}`;
  // About the writer, not about a setting.
  if (status === 401 || status === 403) return `${line}: they refused the writer's login`;
  return line + CHECK_URL;
}

/** No list was ever read. The message is the 503's. */
export class NoInventory extends Error {
  constructor() {
    super("BBUI cannot read the cluster's host list. Try again later.");
  }
}

export type Inventory = {
  /** Says which hosts the cluster has, `hosts` being the names of one write. */
  knows(hosts: readonly string[], authorization: string): Promise<(host: string) => boolean>;
};

type Deps = {
  packsUrl: string;
  fetch: typeof globalThis.fetch;
  now(): number;
  log(line: string): void;
  /** Gives up the read under way, and any later one. Nothing is logged then: BBUI stops. */
  stop: AbortSignal;
};

export function isHostList(answer: unknown): answer is FederatorHosts {
  const hosts = (answer as Partial<FederatorHosts> | null)?.hosts;
  return Array.isArray(hosts) && hosts.every((entry) => typeof entry?.host === 'string');
}

export function createInventory({ packsUrl, fetch, now, log, stop }: Deps): Inventory {
  let list: ReadonlySet<string> | null = null;
  let listAt = 0;
  /** When the last read ended, whether it worked or failed. */
  let readAt = -Infinity;
  let reading: Promise<void> | null = null;
  /** The last line logged since a read worked. */
  let logged: string | null = null;

  /** The names, or the log line that says why there are none. */
  async function ask(authorization: string): Promise<Set<string> | string> {
    const timeout = AbortSignal.timeout(TIMEOUT_MS);
    const signal = AbortSignal.any([timeout, stop]);
    try {
      const response = await fetch(`${packsUrl}/cluster/api/hosts`, {
        // Followed, a redirect would take the writer's login to an address nobody configured.
        redirect: 'manual',
        headers: { Accept: 'application/json', Authorization: authorization },
        signal,
      });
      const { status } = response;
      if (status !== 200) {
        // Left unread, the body would hold its connection.
        response.body?.cancel().catch(() => {});
        return refusalLine(status);
      }
      const answer: unknown = await response.json();
      if (!isHostList(answer)) return NOT_A_LIST;
      // A cluster has hosts: with none, every write that names one would be refused.
      if (answer.hosts.length === 0) return 'the packs gave an empty host list';
      return new Set(answer.hosts.map(({ host }) => host));
    } catch (error) {
      const isLate = timeout.aborted;
      if (!isLate && error instanceof SyntaxError) return NOT_A_LIST;
      return failureLine(error, isLate ? TIMEOUT_MS : null);
    }
  }

  async function read(authorization: string): Promise<void> {
    const answer = await ask(authorization);
    readAt = now();
    if (typeof answer === 'string') {
      // The old list stays, whatever its age.
      if (answer !== logged && !stop.aborted) log(answer);
      logged = answer;
      return;
    }
    list = answer;
    listAt = readAt;
    logged = null;
  }

  return {
    async knows(hosts, authorization) {
      const wanted =
        list === null || now() - listAt >= KEPT_MS || hosts.some((host) => !list!.has(host));
      if (wanted) {
        if (reading === null && now() - readAt >= BETWEEN_READS_MS) {
          reading = read(authorization).finally(() => (reading = null));
        }
        await reading;
      }
      const known = list;
      if (known === null) throw new NoInventory();
      return (host) => known.has(host);
    },
  };
}
