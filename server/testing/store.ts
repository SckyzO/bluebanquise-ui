import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStoreHttp, type Send } from '../../src/data/storeHttp';
import type { PlanHarness } from '../../src/store/contract';
import { createUsersSource } from '../auth/users';
import type { Database } from '../db/database';
import { createRepository } from '../db/repository';
import { createLiveHandler } from '../http/live';
import { createMetrics } from '../http/metrics';
import { loadSite, makeAsset } from '../http/site';
import { createInventory, createSlurmNodes } from '../store/inventory';
import { createServerStore } from '../store/store';
import { writeFixtureDist } from './site';

const START = Date.UTC(2026, 11, 24, 9, 30);
// The accounts of the contract. The password check is a stand-in, so their hashes are never read.
const USERS = { alice: 'admin', jdoe: 'operator', mlefevre: 'operator', akim: 'viewer' };
const SLURM_NODES = ['c001', 'c002', 'c003'];
const NOT_SLURM = 's001';

// What a refused level logs, which the cases of a viewer ask for.
const REFUSED = /^\S+ \S+ refused to \S+: \S+ level needed, user is \S+$/;

const passwordOf = (user: string) => `${user}-pw`;

/**
 * The live handler on the database `open` gives, on an empty directory, with a stand-in for the
 * packs' host lists. Its clock moves `step` ms at each read. The harness calls it over HTTP, as the
 * pages will. `close` rejects with any other line the handler logged, so that a 500 says why.
 */
export async function startStore(
  open: (dir: string) => Promise<Database>,
  step = 1
): Promise<{ harness: PlanHarness; close(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-store-'));
  writeFixtureDist(dir);
  const users = Object.entries(USERS).map(
    ([name, role]) => `  "${name}": {"password_hash": "stand-in", "role": "${role}"}`
  );
  writeFileSync(join(dir, 'users.yml'), ['users:', ...users, ''].join('\n'));

  let time = START;
  const now = () => (time += step);
  const unexpected: string[] = [];
  const log = (line: string) => {
    if (!REFUSED.test(line)) unexpected.push(line);
  };
  const stop = new AbortController();

  const database = await open(dir);
  const repository = createRepository(database, log);
  const lists: Record<string, object> = {
    '/cluster/api/hosts': { hosts: [...SLURM_NODES, NOT_SLURM].map((host) => ({ host })) },
    '/slurm/api/hosts': { hosts: SLURM_NODES.map((host) => ({ host })), as_of: 1, error: null },
  };
  const packs = {
    packsUrl: 'http://packs.invalid',
    fetch: async (url: string | URL | Request) =>
      Response.json(lists[new URL(String(url)).pathname]),
    log,
    stop: stop.signal,
  };
  const inventory = createInventory({ ...packs, now });
  const live = createLiveHandler({
    site: loadSite(dir, { basePath: '/', mode: 'live', tools: [] }),
    config: makeAsset(Buffer.from('{}'), 'application/json'),
    basePath: '/',
    metrics: createMetrics(),
    users: createUsersSource(dir, log),
    verify: async (_, password, user) => password === passwordOf(user),
    clientOf: () => null,
    relay: () => Promise.reject(new Error('The store relays nothing.')),
    repository,
    store: createServerStore({
      repository,
      inventory,
      plans: { isRun: true, slurmNodes: createSlurmNodes(packs) },
      now,
    }),
    inventory,
    now,
    status: { version: '0.0.0', schema: database.opened.schema, engine: database.engine },
    worker: null,
    audit: () => {},
    log,
  });
  const server = createServer(live.handler);
  await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
  const api = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/v1/`;

  const sendAs =
    (user: string): Send =>
    async (path, { headers, ...init }) => {
      const login = Buffer.from(`${user}:${passwordOf(user)}`).toString('base64');
      const res = await fetch(api + path, {
        ...init,
        headers: { ...headers, Authorization: `Basic ${login}` },
      });
      return { status: res.status, etag: res.headers.get('etag'), text: () => res.text() };
    };

  return {
    harness: {
      now,
      as: ({ user }) => createStoreHttp(sendAs(user)),
      free: SLURM_NODES,
      notSlurm: NOT_SLURM,
      unknown: 'c999',
      miss: (id) =>
        repository.write(async (rows) => {
          const plan = await rows.plan(id);
          if (plan === undefined) throw new Error(`There is no plan ${id}.`);
          await rows.savePlan({ ...plan, state: 'waiting' });
          await rows.moveRevision();
        }),
    },
    async close() {
      stop.abort();
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await live.idle();
      await database.close();
      rmSync(dir, { recursive: true, force: true });
      if (unexpected.length > 0) {
        throw new Error(`The handler logged:\n${unexpected.join('\n')}`);
      }
    },
  };
}
