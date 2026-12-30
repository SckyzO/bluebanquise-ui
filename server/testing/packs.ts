// The packs and the federator, played inside the process on a simulated world, for the tests of what
// calls them.
import { FEDERATOR_ROUTES } from '../../lab/site/http/federator';
import { parseJson } from '../../lab/site/http/body';
import { matchRoute, type Route } from '../../lab/site/http/router';
import { SLURM_ROUTES } from '../../lab/site/http/slurm';
import { supervisionRoutes } from '../../lab/site/http/supervision';
import { createProposed } from '../../lab/site/proposed';
import type { SupervisionHostDetail } from '../../src/data/wire';
import type { World } from '../../src/sim/world';
import { PLAN_USER } from '../../src/store/plans';
import { checkRequest } from '../auth/check';
import type { StoredUser } from '../auth/users';
import type { WorkerPack } from '../worker/packs';

function routesOf(isProposed: boolean): Record<WorkerPack, readonly Route[]> {
  const proposed = createProposed(isProposed);
  return {
    cluster: FEDERATOR_ROUTES(proposed),
    supervision: supervisionRoutes(proposed),
    slurm: SLURM_ROUTES,
  };
}

// The password check is a stand-in, `<user>-pw`, so the hashes are never read.
const user = (role: StoredUser['role']): StoredUser => ({ passwordHash: 'stand-in', role });
const USERS = new Map([
  ['alice', user('admin')],
  ['jdoe', user('operator')],
  ['mlefevre', user('operator')],
  ['akim', user('viewer')],
]);

/**
 * When Slurm's pack last read Slurm. Its one worker also does the jobs: it reads nothing during one,
 * then reads right after it, and 5 s later. The world reads every `refresh` seconds, job or not.
 */
function slurmReadAt({ now, packs: { slurm }, actions }: World): number {
  const jobs = actions.filter(({ pack }) => pack === 'slurm');
  const isBusy = (at: number) =>
    jobs.some(({ started, ended }) => started < at && (ended === null || at < ended));
  let regular = slurm.asOf;
  while (isBusy(regular)) regular -= slurm.refresh * 1000;
  const afterJobs = jobs.flatMap(({ ended }) => (ended === null ? [] : [ended, ended + 5000]));
  return Math.max(regular, ...afterJobs.filter((at) => at <= now && !isBusy(at)));
}

/**
 * The world as the packs read it: every date of a read of Slurm comes from this one. The states beside
 * it are still those of now.
 */
const asRead = (world: World): World => ({
  ...world,
  packs: { ...world.packs, slurm: { ...world.packs.slurm, asOf: slurmReadAt(world) } },
});

/**
 * The job that asked for the last pass of a host, null for a pass of the regular loop. The pack
 * probes one host a job, which ends with the pass. The world does not keep it with the pass, and its
 * answers always give null.
 */
function requestIdOf({ actions, byName }: World, name: string): string | null {
  const { last } = byName.get(name)!.sup;
  const asked = actions.find(
    ({ pack, action, hosts, ended }) =>
      pack === 'supervision' &&
      action === 'probe' &&
      hosts.length === 1 &&
      hosts[0] === name &&
      ended === last
  );
  return asked?.id ?? null;
}

/** Apache's own page, for what no pack answers. */
const notFoundPage = () =>
  new Response('<html>Not Found</html>', {
    status: 404,
    headers: { 'Content-Type': 'text/html' },
  });

/** How Node's `fetch` fails when it gets no answer. */
const noAnswer = (code: string) => new TypeError('fetch failed', { cause: { code } });

export type PlayedPacks = typeof globalThis.fetch & {
  /** The pack takes no connection, until what this gives is called. */
  silence(pack: WorkerPack): () => void;
  /** The pack is not installed, until what this gives is called: Apache answers for it. */
  remove(pack: WorkerPack): () => void;
  /**
   * The next request on `path`, `slurm/api/drain` for one, is done, and its answer is lost. Called
   * twice, so are the next two.
   */
  loseAnswer(path: string): void;
  /**
   * The next request on `path` gets no answer in time, and is done only when what this gives is
   * called.
   */
  delay(path: string): () => Promise<void>;
  /** Gives the account of the worker this level from now on. */
  setLevel(role: StoredUser['role']): void;
};

/**
 * A `fetch` that the packs of `world` answer, under any address that ends with `/webui`, with the
 * routes of the lab and their login check. It moves no clock: the caller plays the world. With
 * `proposed` false they are the packs of today, without what BBUI proposes to them.
 */
export function playedPacks(world: World, { proposed = true } = {}): PlayedPacks {
  const routes = routesOf(proposed);
  const isPlayed = (pack: string): pack is WorkerPack => Object.hasOwn(routes, pack);
  const silent = new Set<WorkerPack>();
  const removed = new Set<WorkerPack>();
  const lost: string[] = [];
  /** By path, where the next request on it goes. */
  const delayed = new Map<string, (run: () => Promise<unknown>) => void>();
  let level: StoredUser['role'] = 'operator';

  async function answer(request: Request, pack: string, path: string): Promise<Response> {
    if (!isPlayed(pack) || removed.has(pack)) return notFoundPage();
    const { method, headers } = request;
    const match = matchRoute(routes[pack], method, path);
    const checked = await checkRequest(
      {
        method,
        path: `/${path}`,
        authorization: headers.get('authorization') ?? undefined,
        contentType: headers.get('content-type') ?? undefined,
      },
      match !== null && 'route' in match ? match.route.level : null,
      {
        users: () => new Map([...USERS, [PLAN_USER, user(level)]]),
        verify: async (_, password, name) => password === `${name}-pw`,
        log: () => {},
      }
    );
    if ('refusal' in checked) {
      const { status, headers, body } = checked.refusal;
      return new Response(body, { status, headers });
    }
    if (match === null) return Response.json({ error: 'Not found' }, { status: 404 });
    if ('allow' in match) return Response.json({ error: 'Method not allowed' }, { status: 405 });
    const isRead = method === 'GET';
    const body = isRead ? undefined : parseJson(Buffer.from(await request.arrayBuffer()));
    const reply = match.route.run({
      world: isRead ? asRead(world) : world,
      user: checked.user,
      params: match.params,
      query: new URL(request.url).searchParams,
      body,
    });
    if (pack === 'supervision' && match.route.path === 'api/hosts/:host' && reply.status === 200) {
      const { probes } = reply.body as SupervisionHostDetail;
      if (probes !== null) probes.request_id = requestIdOf(world, match.params.host);
    }
    return Response.json(reply.body, { status: reply.status });
  }

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    request.signal.throwIfAborted();
    const { pathname } = new URL(request.url);
    const [, pack = '', path = ''] = /\/webui\/([^/]+)\/(.*)$/.exec(pathname) ?? [];
    if (isPlayed(pack) && silent.has(pack)) throw noAnswer('ECONNREFUSED');
    const keep = delayed.get(`${pack}/${path}`);
    if (keep !== undefined) {
      delayed.delete(`${pack}/${path}`);
      keep(() => answer(request, pack, path));
      throw noAnswer('UND_ERR_HEADERS_TIMEOUT');
    }
    const answered = await answer(request, pack, path);
    const at = lost.indexOf(`${pack}/${path}`);
    if (at < 0) return answered;
    lost.splice(at, 1);
    throw noAnswer('ECONNRESET');
  };

  /** Adds the pack to `packs`, and gives what takes it out. */
  const during = (packs: Set<WorkerPack>) => (pack: WorkerPack) => {
    packs.add(pack);
    return () => void packs.delete(pack);
  };

  return Object.assign(fetch, {
    silence: during(silent),
    remove: during(removed),
    loseAnswer: (path: string) => void lost.push(path),
    delay(path: string) {
      const asked = new Promise<() => Promise<unknown>>((resolve) => delayed.set(path, resolve));
      return async () => void (await (await asked)());
    },
    setLevel: (role: StoredUser['role']) => void (level = role),
  });
}
