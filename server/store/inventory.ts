// The hosts a write may name, and the Slurm nodes among them: the lists of the federator and of
// Slurm's pack, read with the writer's login.
import type { FederatorHosts, SlurmHosts } from '../../src/data/wire';
import { CHECK_URL, failureLine, isNotInstalled, parseJson } from '../packsFailure';

const KEPT_MS = 10 * 60_000;
const BETWEEN_READS_MS = 30_000;
/** The federator's list is short, and most writes wait for it. */
const HOSTS_LIMIT_MS = 5000;
/**
 * Slurm's list has the state of each node, and is longer. Well under the 20 s after which a page gives
 * up a write: the plan would be made once the page has said that it is not confirmed.
 */
const SLURM_LIMIT_MS = 10_000;

const NOT_A_LIST = `the packs did not answer with a host list${CHECK_URL}`;

/** The line of an answer other than 200. */
function refusalLine(status: number): string {
  const line = `the packs answered ${status}`;
  // About the writer, not about a setting.
  if (status === 401 || status === 403) return `${line}: they refused the writer's login`;
  return line + CHECK_URL;
}

/**
 * A write needs a list of the packs that BBUI does not have: `what`, in the message, which is the
 * 503's.
 */
export class NoInventory extends Error {
  constructor(what = "the cluster's host list") {
    super(`BBUI cannot read ${what}. Try again later.`);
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

/**
 * The list that Slurm's pack answers, or the line that says why it says nothing: when the pack cannot
 * read Slurm, it goes on with the nodes it read last.
 */
export function slurmListOf(body: unknown): (SlurmHosts & { as_of: number }) | string {
  if (!isHostList(body)) return NOT_A_LIST;
  const list = body as SlurmHosts;
  if (list.error !== null || typeof list.as_of !== 'number') return 'the pack does not read Slurm';
  return { ...list, as_of: list.as_of };
}

/** `line` says why there is no answer, for the log. `isGone`: `isNotInstalled` of the answer. */
type NoAnswer = { line: string; isGone: boolean };

/** The JSON the packs answer at `path` within `limitMs`, undefined when it is none. */
async function askPacks(
  { packsUrl, fetch, stop }: Pick<Deps, 'packsUrl' | 'fetch' | 'stop'>,
  path: string,
  authorization: string,
  limitMs: number
): Promise<{ body: unknown } | NoAnswer> {
  const timeout = AbortSignal.timeout(limitMs);
  try {
    const response = await fetch(`${packsUrl}/${path}`, {
      // Followed, a redirect would take the writer's login to an address nobody configured.
      redirect: 'manual',
      headers: { Accept: 'application/json', Authorization: authorization },
      signal: AbortSignal.any([timeout, stop]),
    });
    const { status } = response;
    const body = parseJson(await response.text());
    if (status === 200) return { body };
    return { line: refusalLine(status), isGone: isNotInstalled(status, body) };
  } catch (error) {
    return { line: failureLine(error, timeout.aborted ? limitMs : null), isGone: false };
  }
}

export function createInventory(deps: Deps): Inventory {
  const { now, log, stop } = deps;
  let list: ReadonlySet<string> | null = null;
  let listAt = 0;
  /** When the last read ended, whether it worked or failed. */
  let readAt = -Infinity;
  let reading: Promise<void> | null = null;
  /** The last line logged since a read worked. */
  let logged: string | null = null;

  /** The names, or the log line that says why there are none. */
  async function ask(authorization: string): Promise<Set<string> | string> {
    const answer = await askPacks(deps, 'cluster/api/hosts', authorization, HOSTS_LIMIT_MS);
    if ('line' in answer) return answer.line;
    if (!isHostList(answer.body)) return NOT_A_LIST;
    const { hosts } = answer.body;
    // A cluster has hosts: with none, every write that names one would be refused.
    if (hosts.length === 0) return 'the packs gave an empty host list';
    return new Set(hosts.map(({ host }) => host));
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

/**
 * Reads the names of the Slurm nodes, each time it is called: none on a site without Slurm's pack.
 * Rejects with a `NoInventory` when the pack does not answer, or has not read Slurm: its list then
 * says nothing.
 */
export function createSlurmNodes(
  deps: Omit<Deps, 'now'>
): (authorization: string) => Promise<ReadonlySet<string>> {
  async function ask(authorization: string): Promise<Set<string> | string> {
    const answer = await askPacks(deps, 'slurm/api/hosts', authorization, SLURM_LIMIT_MS);
    if ('line' in answer) return answer.isGone ? new Set() : answer.line;
    const list = slurmListOf(answer.body);
    return typeof list === 'string' ? list : new Set(list.hosts.map(({ host }) => host));
  }

  return async (authorization) => {
    const answer = await ask(authorization);
    if (typeof answer !== 'string') return answer;
    if (!deps.stop.aborted) deps.log(`cannot read the Slurm nodes: ${answer}`);
    throw new NoInventory('the Slurm nodes');
  };
}
