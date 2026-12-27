import { createServer, type Server } from 'node:http';
import { join } from 'node:path';
import { afterEach, beforeEach, vi } from 'vitest';
import { createUsersReader } from '../../../server/auth/users';
import { send } from '../../../server/testing/http';
import { createWorld, type World } from '../../../src/sim/world';
import { createPackHandler, type Pack } from './pack';
import type { Route } from './router';

// A pack's handler on 127.0.0.1:0 over a fresh world, with the fixture users, for the tests of a
// pack's routes.

export const NOW = Date.UTC(2026, 11, 11, 9, 0, 0);
export const users = createUsersReader(
  join(__dirname, '../../../server/auth/fixtures/users'),
  () => {}
);
export const PASSWORDS = { alice: 'alice-pw', jdoe: 'jdoe-pw', akim: 'akim-pw' };

export type Login = keyof typeof PASSWORDS;

/** Registers the hooks that start and close the pack's server for each test. */
export function packServer(pack: Pack, routes: readonly Route[]) {
  let server: Server;
  const afterWrite = vi.fn<() => void>();
  const state = {
    world: undefined as unknown as World,
    log: [] as string[],
    printed: [] as string[],
  };

  beforeEach(async () => {
    state.world = createWorld(NOW);
    state.log = [];
    state.printed = [];
    afterWrite.mockClear();
    server = createServer(
      createPackHandler({
        pack,
        routes: () => routes,
        world: () => state.world,
        users,
        log: (line) => state.log.push(line),
        print: (line) => state.printed.push(line),
        afterWrite,
      })
    );
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });

  afterEach(() => {
    server.closeAllConnections();
    return new Promise<void>((resolve) => server.close(() => resolve()));
  });

  /** A request to the pack, logged in as `as` (an operator by default), a JSON body unless `type` says otherwise. */
  async function call(
    method: string,
    path: string,
    opts: {
      as?: Login;
      json?: unknown;
      body?: string;
      type?: string;
      headers?: Record<string, string>;
    } = {}
  ) {
    const login = opts.as ?? 'jdoe';
    const headers: Record<string, string> = {
      ...opts.headers,
      Authorization: `Basic ${Buffer.from(`${login}:${PASSWORDS[login]}`).toString('base64')}`,
    };
    const body = opts.json !== undefined ? JSON.stringify(opts.json) : opts.body;
    if (body !== undefined) headers['Content-Type'] = opts.type ?? 'application/json';
    const res = await send(server, `/webui/${pack}/${path}`, { method, headers, body });
    const text = res.body.toString('utf8');
    return { status: res.status, text, json: () => JSON.parse(text) as unknown };
  }

  return {
    get world() {
      return state.world;
    },
    get log() {
      return state.log;
    },
    get printed() {
      return state.printed;
    },
    call,
    afterWrite,
    /** The lines of the world's journal. */
    lines: () => state.world.journal.map((j) => j.line),
  };
}
