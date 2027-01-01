// Test helper: BBUI's API with the store in memory, which plays the server for the live source. The
// rules and the roles are the simulator's (src/sim/store.ts), on a world that has a store alone.
import type { Me } from '../../app/session';
import { expand } from '../../data/nodeset';
import type { JournalQuery } from '../../data/model';
import type { World } from '../../sim/world';
import { simStore } from '../../sim/store';
import { StoreError } from '../../store/errors';

export const API = '/webui/bbui/api/v1/';
export const BOARD = `${API}board`;
export const RECORDS = `${API}records/search`;
export const JOURNAL = `${API}journal/search`;
export const THREAD = `${API}thread/search`;
export const NOTES = `${API}notes`;
export const FIRST_SEEN = `${API}first-seen`;
export const recordOf = (host: string) => `${API}hosts/${host}`;

const STATUS = { invalid: 400, forbidden: 403, unknown: 404, conflict: 409 };

type Asked = { method: string; path: string; query: URLSearchParams; init: RequestInit };

/** A store that nobody has written to. Several sources can share it. */
export function standInStore() {
  const world = {
    now: 0,
    byName: { has: () => true },
    caps: { store: 1_000 },
    bbui: {
      entries: [],
      claims: [],
      plans: [],
      lastVisit: new Map(),
      firstSeen: new Map(),
      silenceLinks: [],
      revision: 1,
      nextId: 1,
    },
  } as unknown as World;
  /** The store at this time, as `who` calls it. */
  function as(who: Me) {
    world.now = Date.now();
    return simStore(world, who);
  }

  /** What the server answers, as server/http/api.ts does; undefined for a path that is no route. */
  function answer(who: Me, { method, path, query, init }: Asked): Response | undefined {
    if (!path.startsWith(API)) return undefined;
    const store = as(who);
    const body = JSON.parse((init.body as string | undefined) ?? '{}') as Record<string, never>;
    const hosts = () => (body.hosts ? expand(body.hosts) : []);
    const date = { Date: new Date(Date.now()).toUTCString() };
    // As Apache passes them on: a 304 loses the second.
    const policy = { 'Content-Security-Policy': "default-src 'self'" };
    const say = (status: number, given?: unknown, headers = {}) =>
      new Response(status === 204 || status === 304 ? null : JSON.stringify(given), {
        status,
        headers: { ...date, ...(status !== 304 && policy), ...headers },
      });
    const time = (text: string) => Date.parse(text);
    const [, host, isLogbook] = /^hosts\/([^/]+)(\/logbook)?$/.exec(path.slice(API.length)) ?? [];
    const route = host === undefined ? path.slice(API.length) : `hosts${isLogbook ?? ''}`;
    try {
      switch (`${method} ${route}`) {
        case 'GET board': {
          const today = query.get('today')!;
          const given = store.board(time(today));
          const etag = `"${given.revision}-${today}-${who.user}-${who.role}"`;
          const isHeld = new Headers(init.headers).get('If-None-Match') === etag;
          return say(isHeld ? 304 : 200, given, { ETag: etag });
        }
        case 'GET hosts':
          return say(200, store.host(host!));
        case 'POST records/search':
          return say(200, store.records(hosts()));
        case 'POST thread/search':
          return say(200, store.thread(hosts(), time(body.since!)));
        case 'POST journal/search': {
          const { q = '', chip = null, by = null, plan = null, since, offset, limit } = body;
          const page = { since: time(since!), offset: offset!, limit: limit! };
          const asked: JournalQuery = { text: q, chip, by, plan, hosts: hosts(), ...page };
          return say(200, store.journal(asked));
        }
        case 'POST notes':
          return say(201, { id: store.addNote(hosts(), body.text!) });
        case 'POST hosts/logbook':
          return say(201, { id: store.addLogbookEntry(host!, body as never) });
        case 'PUT claims':
          return say(200, { hosts: store.claim(hosts(), body.take_over!).join(',') });
        case 'POST claims/release':
          store.release(hosts());
          return say(204);
        case 'PUT me/last-visit':
          return say(200, { last_visit: new Date(store.markRead()).toISOString() });
        case 'PUT first-seen': {
          const over = body.ended as { key: string; at: string }[] | undefined;
          const ended = over?.map(({ key, at }) => ({ key, at: time(at) }));
          store.reportFirstSeen(time(body.at!), body.keys!, ended, body.held_only);
          return say(204);
        }
        default:
          return undefined;
      }
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      return say(STATUS[error.kind], { error: error.message });
    }
  }
  return { as, answer, revision: () => world.bbui.revision };
}

export type StandInStore = ReturnType<typeof standInStore>;
