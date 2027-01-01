import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStoreHttp, type Send } from '../../src/data/storeHttp';
import type { PlanHarness } from '../../src/store/contract';
import { CATCH_UP_MS } from '../../src/store/plans';
import { createUsersSource } from '../auth/users';
import type { Database } from '../db/database';
import { createRepository } from '../db/repository';
import { createLiveHandler } from '../http/live';
import { createMetrics } from '../http/metrics';
import { loadSite, makeAsset } from '../http/site';
import { createInventory, createSlurmNodes } from '../store/inventory';
import { createServerStore } from '../store/store';
import { createWorkerParts, PACKS_URL, quietWorld } from './cluster';
import { playedPacks } from './packs';
import { writeFixtureDist } from './site';

const START = Date.UTC(2026, 11, 24, 9, 30);
// The accounts of the contract. The password check is a stand-in, so their hashes are never read.
const USERS = { alice: 'admin', jdoe: 'operator', mlefevre: 'operator', akim: 'viewer' };
const SLURM_NODES = ['c001', 'c002', 'c003'];
const NOT_SLURM = 'io01';
// The packs are only read: one world does for every case.
const PACKS = playedPacks(quietWorld());

// What a refused level logs, which the cases of a viewer ask for.
const REFUSED = /^\S+ \S+ refused to \S+: \S+ level needed, user is \S+$/;

const passwordOf = (user: string) => `${user}-pw`;

/**
 * The live handler on the database `open` gives, on an empty directory, with played packs and a worker
 * that waits. Its clock moves `step` ms at each read. The harness calls it over HTTP, as the pages
 * will. `close` rejects with any other line the handler logged, so that a 500 says why.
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
  const packs = { packsUrl: PACKS_URL, fetch: PACKS, log, stop: stop.signal };
  const worker = createWorkerParts({
    ...packs,
    repository,
    holder: 'here',
    now,
    audit: () => {},
  });
  // It has the lease once, then nothing until a case misses a plan.
  await worker.lease.hold();
  const inventory = createInventory({ ...packs, now });
  const live = createLiveHandler({
    site: loadSite(dir, { basePath: '/', mode: 'live', tools: [], plans: true, demoLogin: false }),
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
    // Nothing runs a plan during a case, but for `miss`.
    worker: { state: () => ({ leader: false, lastTick: null, fault: null }), wake: () => {} },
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
      async miss(id) {
        const plan = await repository.plan(id);
        if (plan === undefined) throw new Error(`There is no plan ${id}.`);
        time = plan.drainAt + CATCH_UP_MS + 60_000;
        await worker.lease.hold();
        for (const step of worker.steps) await step(null);
      },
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
