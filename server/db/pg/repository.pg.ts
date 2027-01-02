import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createServerStore, type Caller } from '../../store/store';
import { testLease } from '../../testing/lease';
import { wordsOf } from '../../worker/words';
import { openDatabase, type Database } from '../database';
import { POSTGRES_MIGRATIONS, type Migration } from '../migrations';
import { openPostgres } from '../postgres';
import { createRepository, type Repository } from '../repository';
import {
  addOldRows,
  MANY_HOSTS_TIMEOUT,
  NEW_PLAN,
  OLD_SCHEMAS,
  testManyHosts,
  testNews,
  testOldRows,
  testPlans,
  testRemovedText,
} from '../testing';

// The repository's SQL where PostgreSQL may differ from SQLite: many rows in one statement, the
// numbers of BIGINT, ON CONFLICT, and two connections that write at once.

const servers = (process.env.BBUI_TEST_PG ?? '').split(' ').filter((url) => url !== '');
if (servers.length === 0) throw new Error('BBUI_TEST_PG names no server: run make test-pg');

const NOW = 1_766_000_000_000;
const HOSTS = Array.from({ length: 400 }, (_, index) => `c${String(index + 1).padStart(3, '0')}`);

const NOTE = {
  kind: 'note',
  hosts: HOSTS,
  action: null,
  text: 'PDU swap',
  part: null,
  serial: null,
  ticket: null,
  by: 'jdoe',
  at: NOW,
} as const;

describe.each(servers.map((url) => [new URL(url).hostname, url]))(
  'createRepository on %s',
  (_, server) => {
    let admin: Client;
    let name: string;
    let databases: Database[];
    let logs: string[];
    let repository: Repository;

    beforeAll(async () => {
      admin = new Client(server);
      await admin.connect();
    });
    afterAll(() => admin.end());

    /** A BBUI of its own on the test's database. */
    async function open(): Promise<Repository> {
      const url = Object.assign(new URL(server), { pathname: `/${name}` }).href;
      const log = (line: string) => void logs.push(line);
      const deps = { appVersion: '0.5.0', now: () => NOW, log };
      const db = await openDatabase({ engine: 'postgresql', url }, deps);
      databases.push(db);
      return createRepository(db, log);
    }

    beforeEach(async () => {
      name = `test_${randomBytes(6).toString('hex')}`;
      await admin.query(`CREATE DATABASE ${name}`);
      databases = [];
      logs = [];
      repository = await open();
    });
    afterEach(async () => {
      for (const db of databases) await db.close();
    });

    it('gives back an entry as it was written', async () => {
      const note = { ...NOTE, hosts: [...HOSTS] };
      const added = await repository.write((rows) => rows.addEntry(note));
      expect(added).toEqual({ ...note, id: 'n-1' });
      const reset = { ...note, kind: 'action', hosts: [], action: 'Power reset' } as const;
      const action = { ...reset, hosts: [], outSince: NOW - 1, batches: 2 };
      await repository.write((rows) => rows.addEntry(action));
      const both = [
        { ...action, id: 'j-2' },
        { ...note, id: 'n-1', outSince: null },
      ];
      expect(await repository.entriesSince(NOW)).toEqual(both);
      expect(await repository.entriesSince(0, NOW)).toEqual([]);
      expect(await repository.entriesOn(['c400', 'nope'])).toEqual([both[1]]);
      expect(await repository.entriesOn(HOSTS, NOW + 1)).toEqual([]);
      // PostgreSQL refuses a null character in a value.
      expect(await repository.entriesOn(['c\0'])).toEqual([]);
      expect(await repository.entriesOn(['c400', 'c\0'])).toEqual([both[1]]);
      expect(logs).toEqual([]);
    });

    it('counts the news without reading the entries', async () => {
      await testNews(repository);
      expect(logs).toEqual([]);
    });

    it('an entry whose text is removed keeps the rest', async () => {
      await testRemovedText(repository);
      expect(logs).toEqual([]);
    });

    it(
      'takes 20,000 hosts in one entry and one claim',
      async () => {
        await testManyHosts(repository);
        expect(logs).toEqual([]);
      },
      MANY_HOSTS_TIMEOUT
    );

    /** How often each node of a plan that reads `entry_hosts` ran. */
    type Plan = { 'Relation Name'?: string; 'Actual Loops': number; Plans?: Plan[] };
    const loopsOf = (plan: Plan): number[] => [
      ...(plan['Relation Name'] === 'entry_hosts' ? [plan['Actual Loops']] : []),
      ...(plan.Plans ?? []).flatMap(loopsOf),
    ];

    it(
      'looks for the hosts once, not once for each entry',
      async () => {
        const hosts = Array.from({ length: 20_000 }, (_, i) => `n${String(i).padStart(5, '0')}`);
        await repository.write(async (rows) => {
          for (let i = 0; i < 12; i += 1) await rows.addEntry({ ...NOTE, hosts });
          for (const host of hosts.slice(0, 300)) await rows.addEntry({ ...NOTE, hosts: [host] });
        });
        const db = databases.at(-1)!;
        const asked: Parameters<Database['query']>[] = [];
        const query: Database['query'] = (...statement) => {
          asked.push(statement);
          return db.query(...statement);
        };
        const read = createRepository({ ...db, query }, (line) => void logs.push(line));
        expect(await read.entriesOn(hosts.slice(0, 1000))).toHaveLength(312);
        expect(asked).toHaveLength(1);
        const [sql, params] = asked[0]!;
        const expectOneLook = async () => {
          const [row] = await db.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${sql}`, params);
          const [{ Plan: plan }] = row!['QUERY PLAN'] as unknown as [{ Plan: Plan }];
          const loops = loopsOf(plan);
          expect(loops).toHaveLength(1);
          // Once in each process, when PostgreSQL shares the work. The entries are 312.
          expect(loops[0]).toBeLessThan(12);
        };
        await expectOneLook();
        await db.query('ANALYZE');
        await expectOneLook();
      },
      MANY_HOSTS_TIMEOUT
    );

    it.each(OLD_SCHEMAS)('a database at schema %i keeps what it has', async (schema) => {
      const old = `${name}_old`;
      await admin.query(`CREATE DATABASE ${old}`);
      const url = Object.assign(new URL(server), { pathname: `/${old}` }).href;
      const start = async (migrations: Migration[]) => {
        const log = (line: string) => void logs.push(line);
        const db = await openPostgres(url, {
          migrations,
          appVersion: '0.5.0',
          now: () => NOW,
          log,
        });
        databases.push(db);
        return db;
      };
      await addOldRows(await start(POSTGRES_MIGRATIONS.slice(0, schema)), schema);
      const moved = await start(POSTGRES_MIGRATIONS);
      const last = POSTGRES_MIGRATIONS.length;
      expect(moved.opened).toEqual({ from: schema, schema: last, copy: null });
      const log = (line: string) => void logs.push(line);
      await testOldRows(createRepository(moved, log), schema);
    });

    it('takes hosts out of their claims, and never gives an id twice', async () => {
      const claim = { hosts: [...HOSTS], by: 'jdoe', since: NOW };
      const first = await repository.write((rows) => rows.addClaim(claim));
      expect(await repository.claims()).toEqual([{ ...claim, id: 'c-1' }]);
      await repository.write((rows) => rows.leaveClaims(HOSTS.slice(1), []));
      expect(await repository.claims()).toEqual([{ ...claim, id: 'c-1', hosts: ['c001'] }]);
      await repository.write((rows) => rows.leaveClaims(['c001'], [first]));
      expect(await repository.claims()).toEqual([]);
      expect((await repository.write((rows) => rows.addClaim(claim))).id).toBe('c-2');
    });

    it('a broken constraint is no outage, and leaves no row', async () => {
      const claim = { hosts: ['c001'], by: 'jdoe', since: NOW };
      await repository.write((rows) => rows.addClaim(claim));
      const twice = repository.write((rows) =>
        rows.addClaim({ ...claim, hosts: ['c002', 'c001'] })
      );
      await expect(twice).rejects.toThrow(/unique/i);
      expect(await repository.claims()).toEqual([{ ...claim, id: 'c-1' }]);
      expect(logs).toEqual([]);
    });

    it('keeps the first time of 5000 keys, and when each was last sent', async () => {
      const keys = Array.from({ length: 5000 }, (_, index) => `c001|reason ${index}`);
      await repository.write((rows) => rows.sendFirstSeen(keys, NOW - 5, NOW));
      await repository.write((rows) => rows.sendFirstSeen(keys.slice(1), NOW, NOW + 1));
      const seen = await repository.firstSeen();
      expect(seen.size).toBe(5000);
      expect(seen.get(keys[0]!)).toEqual({ at: NOW - 5, lastSent: NOW });
      expect(seen.get(keys[1]!)).toEqual({ at: NOW - 5, lastSent: NOW + 1 });
      await repository.write((rows) => rows.dropFirstSeen(keys.slice(1)));
      expect([...(await repository.firstSeen()).keys()]).toEqual([keys[0]]);
    });

    it('moves the revision and the last visit', async () => {
      for (const at of [NOW, NOW + 1]) {
        await repository.write(async (rows) => {
          await rows.setLastVisit('jdoe', at);
          await rows.moveRevision();
        });
      }
      expect(await repository.lastVisit('jdoe')).toBe(NOW + 1);
      expect(await repository.revision()).toBe(2);
    });

    describe('the plans', () => {
      testPlans(() => repository);

      it('take what a pack says of a node, a null character in it or not', async () => {
        const said = 'c001: bad\0thing';
        const keep = (note: string) =>
          repository.write(async (rows) => {
            await rows.setWork('p-1', new Map([['c001', { job: null, note }]]));
            await rows.addEntry({ ...NOTE, hosts: ['c001'], text: note });
          });
        await repository.write((rows) => rows.addPlan(NEW_PLAN));
        await expect(keep(said)).rejects.toThrow();
        await keep(wordsOf(said, 'c001'));
        const { work } = (await repository.plan('p-1'))!;
        expect(work.get('c001')?.note).toBe('the node: bad thing');
        expect(await repository.entriesOn(['c001'])).toMatchObject([
          { text: 'the node: bad thing' },
        ]);
      });
    });

    describe('the lease of the worker', () => {
      testLease(async () => [repository, await open()]);
    });

    /** The stores of two BBUI on the database, and a writer for each. */
    async function twoStores() {
      const inventory = { knows: async () => () => true };
      const plans = { isRun: true, slurmNodes: async () => new Set<string>() };
      const stores = [repository, await open()].map((rows) =>
        createServerStore({ repository: rows, inventory, plans, now: () => NOW })
      );
      const users = ['jdoe', 'alice'].map((user): Caller => ({
        user,
        role: 'operator',
        authorization: '',
      }));
      return { stores, users };
    }

    it('of two plans at once on one host, from two BBUI, one is taken', async () => {
      const { stores, users } = await twoStores();
      for (let round = 0; round < 10; round += 1) {
        const input = {
          kind: 'maintenance' as const,
          hosts: [`c${round}`],
          reason: 'PDU swap',
          drainAt: NOW,
          startsAt: NOW + 3_600_000,
          endsAt: NOW + 7_200_000,
          assignee: 'akim',
        };
        const asked = await Promise.allSettled(
          stores.map((store, at) => store.plan(users[at]!, input))
        );
        expect(asked.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
        expect(asked.find(({ status }) => status === 'rejected')).toMatchObject({
          reason: { kind: 'conflict' },
        });
      }
      expect(await repository.plans('live')).toHaveLength(10);
    });

    it('two takes at once, from two BBUI, give one claim', async () => {
      const { stores, users } = await twoStores();
      for (let round = 0; round < 20; round += 1) {
        const [a, b, c] = ['a', 'b', 'c'].map((host) => `${host}${round}`) as [
          string,
          string,
          string,
        ];
        const taken = await Promise.all([
          stores[0]!.claim(users[0]!, [a, b], false),
          stores[1]!.claim(users[1]!, [b, c], false),
        ]);
        expect(taken.flatMap((claim) => claim?.hosts ?? []).sort()).toEqual([a, b, c]);
      }
      expect((await repository.claims()).flatMap((claim) => claim.hosts)).toHaveLength(60);
    });
  }
);
