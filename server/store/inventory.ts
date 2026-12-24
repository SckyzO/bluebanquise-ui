// The hosts a write may name: the federator's list, read with the writer's login.
import type { FederatorHosts } from '../../src/data/wire';
import { errorCode } from '../relay/relay';

const KEPT_MS = 10 * 60_000;
const BETWEEN_READS_MS = 30_000;
const TIMEOUT_MS = 5000;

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
};

function isHostList(answer: unknown): answer is FederatorHosts {
  const hosts = (answer as Partial<FederatorHosts> | null)?.hosts;
  return Array.isArray(hosts) && hosts.every((entry) => typeof entry?.host === 'string');
}

export function createInventory({ packsUrl, fetch, now, log }: Deps): Inventory {
  let list: ReadonlySet<string> | null = null;
  let listAt = 0;
  /** When the last read ended, whether it worked or failed. */
  let readAt = -Infinity;
  let reading: Promise<void> | null = null;
  let logged = false;

  /** The names, or why there are none. No line of it quotes an error: it may hold the login. */
  async function ask(authorization: string): Promise<Set<string> | string> {
    const signal = AbortSignal.timeout(TIMEOUT_MS);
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
        const hint = status >= 300 && status < 400 ? ': check BBUI_PACKS_URL' : '';
        return `the packs answered ${status}${hint}`;
      }
      const answer: unknown = await response.json();
      if (!isHostList(answer)) return 'the packs did not answer with a host list';
      // A cluster has hosts: with none, every write that names one would be refused.
      if (answer.hosts.length === 0) return 'the packs gave an empty host list';
      return new Set(answer.hosts.map(({ host }) => host));
    } catch (error) {
      if (signal.aborted) return `the packs did not answer in ${TIMEOUT_MS / 1000} seconds`;
      if (error instanceof SyntaxError) return 'the packs did not answer with a host list';
      return `the packs do not answer: ${errorCode(error)}`;
    }
  }

  async function read(authorization: string): Promise<void> {
    const answer = await ask(authorization);
    readAt = now();
    if (typeof answer === 'string') {
      // The old list stays, whatever its age.
      if (!logged) log(answer);
      logged = true;
      return;
    }
    list = answer;
    listAt = readAt;
    logged = false;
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
