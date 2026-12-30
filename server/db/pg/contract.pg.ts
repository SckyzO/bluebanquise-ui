import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, describe } from 'vitest';
import { planContract, storeContract } from '../../../src/store/contract';
import { startStore } from '../../testing/store';
import { openDatabase } from '../database';

// The store's contract over HTTP, on each PostgreSQL.

const servers = (process.env.BBUI_TEST_PG ?? '').split(' ').filter((url) => url !== '');
if (servers.length === 0) throw new Error('BBUI_TEST_PG names no server: run make test-pg');

const DEPS = { appVersion: '0.0.0', now: () => 0, log: () => {} };

describe.each(servers.map((url) => [new URL(url).hostname, url]))('on %s', (host, server) => {
  let admin: Client;
  const started: { name: string; close(): Promise<void> }[] = [];

  beforeAll(async () => {
    admin = new Client(server);
    await admin.connect();
  });
  afterAll(() => admin.end());
  afterEach(async () => {
    for (const { name, close } of started.splice(0)) {
      try {
        await close();
      } finally {
        await admin.query(`DROP DATABASE ${name}`);
      }
    }
  });

  async function start() {
    const name = `test_${randomBytes(6).toString('hex')}`;
    await admin.query(`CREATE DATABASE ${name}`);
    const url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
    const store = await startStore(() => openDatabase({ engine: 'postgresql', url }, DEPS));
    started.push({ name, close: store.close });
    return store.harness;
  }

  storeContract(`the store over HTTP on ${host}`, start);
  planContract(`the plans over HTTP on ${host}`, start);
});
