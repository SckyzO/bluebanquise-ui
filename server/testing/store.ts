import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStoreHttp, type Send } from '../../src/data/storeHttp';
import type { StoreHarness } from '../../src/store/contract';
import { createUsersSource } from '../auth/users';
import type { Database } from '../db/database';
import { createRepository } from '../db/repository';
import { createLiveHandler } from '../http/live';
import { createMetrics } from '../http/metrics';
import { loadSite, makeAsset } from '../http/site';
import { createInventory } from '../store/inventory';
import { createServerStore } from '../store/store';
import { writeFixtureDist } from './site';

const START = Date.UTC(2026, 11, 24, 9, 30);
// The accounts of the contract. The password check is a stand-in, so their hashes are never read.
const USERS = { jdoe: 'operator', mlefevre: 'operator', akim: 'viewer' };
const HOSTS = ['c001', 'c002', 'c003'];

const passwordOf = (user: string) => `${user}-pw`;

/**
 * The live handler on the database `open` gives, on an empty directory, with a stand-in for the
 * packs' host list. Its clock moves `step` ms at each read. The harness calls it over HTTP, as the
 * pages will.
 */
export async function startStore(
  open: (dir: string) => Promise<Database>,
  step = 1
): Promise<{ harness: StoreHarness; close(): Promise<void> }> {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-store-'));
  writeFixtureDist(dir);
  const users = Object.entries(USERS).map(
    ([name, role]) => `  "${name}": {"password_hash": "stand-in", "role": "${role}"}`
  );
  writeFileSync(join(dir, 'users.yml'), ['users:', ...users, ''].join('\n'));

  let time = START;
  const now = () => (time += step);
  // A refusal logs its line too, which no case reads.
  const log = () => {};

  const database = await open(dir);
  const repository = createRepository(database, log);
  const inventory = createInventory({
    packsUrl: 'http://packs.invalid',
    fetch: async () => Response.json({ hosts: HOSTS.map((host) => ({ host })) }),
    now,
    log,
  });
  const live = createLiveHandler({
    site: loadSite(dir, { basePath: '/', mode: 'live', tools: [] }),
    config: makeAsset(Buffer.from('{}'), 'application/json'),
    basePath: '/',
    metrics: createMetrics(),
    users: createUsersSource(dir, log),
    verify: async (_, password, user) => password === passwordOf(user),
    relay: () => Promise.reject(new Error('The store relays nothing.')),
    repository,
    store: createServerStore({ repository, inventory, now }),
    inventory,
    now,
    status: { version: '0.0.0', schema: database.opened.schema, engine: database.engine },
    audit: log,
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
      free: HOSTS,
      unknown: 'c999',
    },
    async close() {
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
      await live.idle();
      await database.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
