import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { JournalQuery } from '../../src/data/model';
import { expand } from '../../src/data/nodeset';
import type { PlanInput } from '../../src/data/plans';
import type { ActionRecord } from '../../src/data/runAction';
import { openDatabase, type Database, type Statements, type Value } from '../db/database';
import { createRepository, type PlanRow, type Repository } from '../db/repository';
import { failure } from '../db/testing';
import { NoInventory } from './inventory';
import { createServerStore, NoWorker, type Caller, type ServerStore } from './store';

// What the contract suite (src/store/contract.ts) cannot see from outside.

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 11, 9);
const TODAY = Date.UTC(2026, 11, 11);
const iso = (at: number) => new Date(at).toISOString();

const caller = (user: string, role: Caller['role'] = 'operator'): Caller => ({
  user,
  role,
  authorization: `Basic ${user}`,
});
const JDOE = caller('jdoe');
const ALICE = caller('alice');
const MLEFEVRE = caller('mlefevre');
const AKIM = caller('akim', 'viewer');
const ADMIN = caller('alice', 'admin');

/** `c001` to `c<count>`. */
const nodes = (count: number) =>
  Array.from({ length: count }, (_, index) => `c${String(index + 1).padStart(3, '0')}`);
const everything: JournalQuery = {
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since: 0,
  offset: 0,
  limit: 50,
};

describe('createServerStore on a SQLite file', () => {
  let dir: string;
  let db: Database;
  let logs: string[];
  /** The parameters of each statement sent, in a write or not. */
  let sent: Value[][];
  let clock: number;
  /** The federator's list, null when none was ever read. */
  let cluster: Set<string> | null;
  /** The logins the inventory was asked with. */
  let asked: string[];
  /** The Slurm nodes, null when Slurm does not answer, and the logins it was asked with. */
  let slurm: Set<string> | null;
  let askedSlurm: string[];
  let repository: Repository;
  let store: ServerStore;

  const storeOn = (rows: Repository, isRun = true) =>
    createServerStore({
      repository: rows,
      inventory: {
        knows: async (_, authorization) => {
          asked.push(authorization);
          const list = cluster;
          if (list === null) throw new NoInventory();
          return (host) => list.has(host);
        },
      },
      plans: {
        isRun,
        slurmNodes: async (authorization) => {
          askedSlurm.push(authorization);
          if (slurm === null) throw new NoInventory('the Slurm nodes');
          return slurm;
        },
      },
      now: () => clock,
    });

  beforeEach(async () => {
    logs = [];
    sent = [];
    asked = [];
    clock = NOW;
    cluster = new Set(nodes(400));
    slurm = new Set(['c001', 'c002']);
    askedSlurm = [];
    dir = mkdtempSync(join(tmpdir(), 'bbui-store-'));
    const log = (line: string) => void logs.push(line);
    const deps = { appVersion: '0.5.0', now: () => NOW, log };
    db = await openDatabase({ engine: 'sqlite', path: join(dir, 'bbui.db') }, deps);
    const spied = ({ query }: Statements): Statements => ({
      query: (sql, params = []) => {
        sent.push(params);
        return query(sql, params);
      },
    });
    repository = createRepository(
      { ...db, ...spied(db), write: (work) => db.write((tx) => work(spied(tx))) },
      log
    );
    store = storeOn(repository);
  });
  afterEach(async () => {
    await db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** The statements that `work` sends. */
  async function statementsOf(work: () => Promise<unknown>): Promise<Value[][]> {
    sent = [];
    await work();
    return sent;
  }

  const count = async (table: string) =>
    (await db.query(`SELECT count(*) AS rows FROM ${table}`))[0]!.rows;

  it('two takes at once give one claim', async () => {
    for (let round = 0; round < 20; round += 1) {
      const [a, b, c] = ['a', 'b', 'c'].map((name) => `${name}${round}`) as [
        string,
        string,
        string,
      ];
      cluster = new Set([a, b, c]);
      const [jdoe, alice] = await Promise.all([
        store.claim(JDOE, [a, b], false),
        store.claim(ALICE, [b, c], false),
      ]);
      // Each is told exactly what they got, and each node has one holder.
      expect([...(jdoe?.hosts ?? []), ...(alice?.hosts ?? [])].sort()).toEqual([a, b, c]);
      const holder = async (host: string) => (await store.host(JDOE, host)).claim?.user;
      for (const host of jdoe?.hosts ?? []) expect(await holder(host)).toBe('jdoe');
      for (const host of alice?.hosts ?? []) expect(await holder(host)).toBe('alice');
    }
    expect(await count('claim_hosts')).toBe(60);
  });

  it('two takes over at once leave one claim', async () => {
    await store.claim(MLEFEVRE, ['c001', 'c002'], false);
    await Promise.all([
      store.claim(JDOE, ['c001', 'c002'], true),
      store.claim(ALICE, ['c001', 'c002'], true),
    ]);
    const { claims } = await store.board(JDOE, TODAY);
    expect(claims).toHaveLength(1);
    expect(claims[0]).toMatchObject({ hosts: 'c[001-002]' });
    expect(await count('claims')).toBe(1);
  });

  it('a claim on a host that left: its holder lets go of it, and takes nothing new on it', async () => {
    await store.claim(JDOE, ['c001', 'c002'], false);
    await store.addNote(ALICE, ['c001'], 'Fan noisy');
    cluster!.delete('c001');
    const gone = { kind: 'unknown', message: 'c001 is not in the inventory' };
    expect(await failure(store.claim(ALICE, ['c001'], true))).toMatchObject(gone);
    expect(await failure(store.addNote(JDOE, ['c001'], 'Fan swapped'))).toMatchObject(gone);
    expect(await store.release(JDOE, ['c001'])).toEqual(['c001']);
    const record = await store.host(JDOE, 'c001');
    expect(record.claim).toBeNull();
    expect(record.notes.map((note) => note.text)).toEqual(['Fan noisy']);
    // Nobody holds it any more: a release does not know it either.
    expect(await failure(store.release(JDOE, ['c001']))).toMatchObject(gone);
  });

  it('a host with any trace has a record, one with none is unknown', async () => {
    await store.recordAction(JDOE, { hosts: ['c001'], action: 'Power reset', text: '' });
    await store.claim(JDOE, ['c002'], false);
    // Its claim is its only trace.
    await db.query('DELETE FROM entry_hosts WHERE host = $1', ['c002']);
    cluster = new Set(['c003']);
    expect((await store.host(AKIM, 'c001')).notes).toEqual([]);
    expect((await store.host(AKIM, 'c002')).claim?.user).toBe('jdoe');
    expect((await store.host(AKIM, 'c003')).host).toBe('c003');
    expect(await failure(store.host(AKIM, 'c004'))).toMatchObject({ kind: 'unknown' });
  });

  it('with no host list, a host has its record, and no write that names one passes but a release', async () => {
    await store.claim(JDOE, ['c001'], false);
    cluster = null;
    expect((await store.host(JDOE, 'c001')).claim?.user).toBe('jdoe');
    expect(await store.host(JDOE, 'c002')).toEqual({
      host: 'c002',
      notes: [],
      claim: null,
      logbook: [],
    });
    expect(await failure(store.addNote(JDOE, ['c001'], 'x'))).toBeInstanceOf(NoInventory);
    expect(await failure(store.claim(ALICE, ['c001'], true))).toBeInstanceOf(NoInventory);
    // Whoever holds a host can let go of it, whatever the packs answer.
    expect(await failure(store.release(ALICE, ['c001']))).toMatchObject({
      kind: 'conflict',
      message: 'c001 is assigned to jdoe, not to alice.',
    });
    expect(await store.release(JDOE, ['c001', 'c002'])).toEqual(['c001']);
    expect((await store.host(JDOE, 'c001')).claim).toBeNull();
    expect(await failure(store.release(JDOE, ['c001']))).toMatchObject({
      kind: 'conflict',
      message: 'c001 is not assigned to anyone.',
    });
  });

  // Its names would be anything that was typed, and every board gives them for days.
  it('with no host list, an action on a node leaves no record', async () => {
    await store.addNote(JDOE, ['c001'], 'Fan noisy');
    const before = [await store.revision(), await store.journal(JDOE, everything)];
    cluster = null;
    const action = { hosts: ['c001'], action: 'Power reset', text: '' };
    expect(await failure(store.recordAction(JDOE, action))).toBeInstanceOf(NoInventory);
    expect([await store.revision(), await store.journal(JDOE, everything)]).toEqual(before);
  });

  it("asks the packs with the writer's login, and nothing for a viewer", async () => {
    await store.addNote(JDOE, ['c001'], 'Fan noisy');
    expect(asked).toEqual(['Basic jdoe']);
    const refused = { kind: 'forbidden' };
    expect(await failure(store.addNote(AKIM, ['c001'], 'x'))).toMatchObject(refused);
    expect(await failure(store.claim(AKIM, ['c001'], true))).toMatchObject(refused);
    expect(await failure(store.release(AKIM, ['c001']))).toMatchObject(refused);
    expect(await failure(store.records(AKIM, ['c001']))).toMatchObject(refused);
    expect(asked).toEqual(['Basic jdoe']);
  });

  it("reads the board's revision first", async () => {
    await store.addNote(JDOE, ['c001'], 'first');
    let interrupts = true;
    const board = await storeOn({
      ...repository,
      entriesSince: async (...window) => {
        if (interrupts) {
          interrupts = false;
          await store.addNote(ALICE, ['c001'], 'second');
        }
        return repository.entriesSince(...window);
      },
    }).board(JDOE, TODAY);
    expect(board.last_updates.map((e) => [e.hosts, e.text])).toEqual([['c001', 'second']]);
    expect(board.revision).toBe(1);
    expect(await store.revision()).toBe(2);
  });

  it('a board reads 7 days of entries, and counts the news of an older visit', async () => {
    clock = NOW - 60 * DAY;
    await store.markRead(JDOE);
    clock = NOW - 50 * DAY;
    await store.addNote(ALICE, ['c001'], 'Fan noisy');
    clock = NOW;
    const windows: number[][] = [];
    const board = await storeOn({
      ...repository,
      entriesSince: (...window) => {
        windows.push(window.filter((at) => at !== undefined));
        return repository.entriesSince(...window);
      },
    }).board(JDOE, TODAY);
    expect(board.since_last_visit).toEqual({ notes: 1, maintenances: 0 });
    expect(windows).toEqual([[NOW - 7 * DAY]]);
  });

  it('a board counts from the last visit, and reads from the oldest time out', async () => {
    clock = NOW - 60 * DAY;
    await store.addNote(ALICE, ['c001'], 'waiting for a PSU');
    clock = NOW - 20 * DAY;
    await store.markRead(JDOE);
    clock = NOW - 10 * DAY;
    await store.addNote(ALICE, ['c002'], 'Fan noisy');
    clock = NOW;
    // Before any return: nothing reads the entries as far back as the visit.
    expect((await store.board(JDOE, TODAY)).since_last_visit.notes).toBe(1);
    const back = { action: 'End maintenance', text: 'done', outSince: NOW - 61 * DAY };
    await store.recordAction(ALICE, { hosts: ['c001'], ...back });
    const board = await store.board(JDOE, TODAY);
    expect(board.back.map(({ title }) => title)).toEqual(['waiting for a PSU']);
    expect(board.since_last_visit.notes).toBe(1);
    // Last updates keep to the 7 days.
    expect(board.last_updates.map((e) => e.hosts)).toEqual(['c001']);
  });

  it('ids are never used twice', async () => {
    const first = await store.claim(JDOE, ['c001'], false);
    await store.release(JDOE, ['c001']);
    const second = await store.claim(JDOE, ['c001'], false);
    expect([first?.id, second?.id]).toEqual(['c-1', 'c-2']);
    // The entries of the three events have a sequence of their own.
    expect((await store.addNote(JDOE, ['c001'], 'x')).id).toBe('n-4');
  });

  it('of two entries of the same millisecond, the last written comes first', async () => {
    for (const text of ['one', 'two', 'three']) await store.addNote(JDOE, ['c001'], text);
    const { entries } = await store.journal(JDOE, everything);
    expect(entries.map((entry) => entry.text)).toEqual(['three', 'two', 'one']);
  });

  it('writes its rows in as few statements as they need', async () => {
    const keys = (count: number, cause: string) => nodes(count).map((host) => `${host}|${cause}`);
    const writes: [string, (hosts: string[]) => Promise<unknown>][] = [
      ['note', (hosts) => store.addNote(JDOE, hosts, 'PDU swap')],
      ['claim', (hosts) => store.claim(JDOE, hosts, false)],
      ['take over', (hosts) => store.claim(ALICE, hosts, true)],
      ['release', (hosts) => store.release(ALICE, hosts)],
    ];
    for (const [name, write] of writes) {
      const one = await statementsOf(() => write(['c001']));
      const many = await statementsOf(() => write(nodes(400).slice(1)));
      expect([name, many.length]).toEqual([name, one.length]);
    }
    const report = (keys: string[]) =>
      statementsOf(() => store.reportFirstSeen(JDOE, NOW, keys, []));
    const one = await report(keys(1, 'one'));
    expect((await report(keys(1000, 'many'))).length).toBe(one.length);
    // Beyond the rows of one statement, one more for each 1000.
    expect((await report(keys(5000, 'more'))).length).toBe(one.length + 4);
    // The same set again, as every open page sends it.
    expect((await report(keys(1000, 'many'))).length).toBeLessThan(one.length);
    expect(await count('first_seen')).toBe(6001);
  });

  it('caps the values of a statement', async () => {
    const keys = nodes(35_000);
    const statements = await statementsOf(() => store.reportFirstSeen(JDOE, NOW, keys, []));
    expect(Math.max(...statements.map((params) => params.length))).toBeLessThan(32_766);
    expect(await count('first_seen')).toBe(35_000);
  });

  it('a host named twice is written once', async () => {
    await store.addNote(JDOE, ['c001', 'c001'], 'Fan noisy');
    expect((await store.host(JDOE, 'c001')).notes).toHaveLength(1);
    expect((await store.claim(JDOE, ['c002', 'c002'], false))?.hosts).toEqual(['c002']);
  });

  it('a refused write leaves no row and moves no revision', async () => {
    await store.claim(ALICE, ['c002'], false);
    const before = [await count('entries'), await count('claim_hosts'), await store.revision()];
    const refusals: [string, Promise<unknown>][] = [
      ['invalid', store.addNote(JDOE, ['c001'], ' ')],
      [
        'invalid',
        store.addLogbookEntry(JDOE, 'c001', { text: '', part: null, serial: null, ticket: null }),
      ],
      ['invalid', store.recordAction(JDOE, { hosts: ['c001'], action: ' ', text: '' })],
      ['unknown', store.claim(JDOE, ['c001', 'nope'], false)],
      ['conflict', store.release(JDOE, ['c002'])],
      ['invalid', store.reportFirstSeen(JDOE, NaN, ['c001|down'], [])],
      ['invalid', store.markRead(caller(' '))],
    ];
    for (const [kind, writing] of refusals) expect(await failure(writing)).toMatchObject({ kind });
    // Nothing is left to take: not a refusal, and no write either.
    expect(await store.claim(ALICE, ['c002'], false)).toBeNull();
    expect([await count('entries'), await count('claim_hosts'), await store.revision()]).toEqual(
      before
    );
    expect(await count('first_seen')).toBe(0);
    expect(logs).toEqual([]);
  });

  it('refuses a node set that it could not read back, before the packs are asked', async () => {
    // Each piece passes, and the bracket that joins them has more characters than one may.
    const hosts = expand('cluster-a-compute[00001-15000],cluster-a-compute[15001-29999]');
    cluster = new Set(['c001', ...hosts]);
    await store.addNote(JDOE, ['c001'], 'Fan noisy');
    asked = [];
    const refused = {
      name: 'StoreError',
      kind: 'invalid',
      message: 'The node set has names that are too long',
    };
    const record = { hosts, action: 'Power reset', text: '' };
    const errors = [
      await failure(store.addNote(JDOE, hosts, 'PDU swap')),
      await failure(store.recordAction(JDOE, record)),
      await failure(store.claim(JDOE, hosts, false)),
      await failure(store.release(JDOE, hosts)),
    ];
    for (const error of errors) expect(error).toMatchObject(refused);
    // The role comes first.
    expect(await failure(store.addNote(AKIM, hosts, 'x'))).toMatchObject({ kind: 'forbidden' });
    expect(asked).toEqual([]);
    expect([await count('entries'), await count('claims')]).toEqual([1, 0]);
    expect((await store.journal(JDOE, everything)).total).toBe(1);
    expect((await store.board(JDOE, TODAY)).last_updates.map((e) => e.hosts)).toEqual(['c001']);
  });

  it('a write that names no host asks the packs nothing', async () => {
    cluster = null;
    const silence = { hosts: [], action: 'Silence', text: 'Network cut' };
    expect(await store.recordAction(JDOE, silence)).toMatchObject({ id: 'j-1', hosts: [] });
    expect(await failure(store.addNote(JDOE, [], 'x'))).toMatchObject({
      message: 'A note needs a node.',
    });
    expect(await failure(store.release(JDOE, []))).toMatchObject({
      message: 'A release needs a node.',
    });
    expect(await store.claim(JDOE, [], false)).toBeNull();
    expect(asked).toEqual([]);
  });

  it('takes nothing from an action record but its own fields', async () => {
    const forged = { kind: 'note', part: 'DIMM', plan: 'p-1', by: 'root', at: 1, id: 'n-9' };
    const record: ActionRecord = { hosts: ['c001'], action: 'Power reset', text: 'Hung' };
    const entry = await store.recordAction(JDOE, { ...record, ...forged });
    expect(entry).toEqual({
      ...record,
      id: 'j-1',
      kind: 'action',
      part: null,
      serial: null,
      ticket: null,
      by: 'jdoe',
      at: NOW,
    });
  });

  it('a name with a null character is on no entry', async () => {
    await store.addNote(JDOE, ['c001'], 'Fan noisy');
    const sent = await statementsOf(() => store.thread(JDOE, ['c001', 'c\0'], 0));
    expect(sent.flat()).not.toContain('c\0');
    expect((await store.thread(JDOE, ['c001', 'c\0'], 0)).entries).toHaveLength(1);
    expect(await failure(store.host(JDOE, 'c\0'))).toMatchObject({ kind: 'unknown' });
  });

  it('a write that fails half way leaves no row', async () => {
    // The claim is written, then its hosts are refused.
    await db.query('DROP TABLE claim_hosts');
    await db.query(
      'CREATE TABLE claim_hosts (host TEXT PRIMARY KEY, claim_id INTEGER CHECK (claim_id < 0))'
    );
    expect(await failure(store.claim(JDOE, ['c001'], false))).toHaveProperty(
      'message',
      expect.stringMatching(/check/i)
    );
    expect([await count('claims'), await count('entries'), await store.revision()]).toEqual([
      0, 0, 0,
    ]);
    expect(logs).toEqual([]);
  });

  it('forgets a signal that no page sent for a day, and moves the revision when one comes or goes', async () => {
    const seen = async () => (await store.board(JDOE, TODAY)).first_seen;
    await store.reportFirstSeen(JDOE, NOW - HOUR, ['c001|down', 'c002|down'], []);
    expect(await store.revision()).toBe(1);
    clock = NOW + DAY / 2;
    await store.reportFirstSeen(JDOE, clock, ['c001|down'], []);
    // Sent again: it keeps its time.
    expect(await store.revision()).toBe(1);
    expect(await seen()).toEqual({
      'c001|down': iso(NOW - HOUR),
      'c002|down': iso(NOW - HOUR),
    });
    clock = NOW + DAY;
    await store.reportFirstSeen(JDOE, clock, ['c001|down'], []);
    expect(await store.revision()).toBe(2);
    expect(await seen()).toEqual({ 'c001|down': iso(NOW - HOUR) });
  });

  it('a key that is not well-formed text is new once', async () => {
    // Half of a surrogate pair, as a pack may send a byte it could not read: the database changes it.
    const keys = ['c001|fan \udce9', 'c001|fan \udce8'];
    await store.reportFirstSeen(JDOE, NOW, keys, []);
    await store.reportFirstSeen(JDOE, NOW, keys, []);
    expect(await store.revision()).toBe(1);
    // And it ends as the database has it.
    const ended = keys.map((key) => ({ key, at: NOW + 1 }));
    clock = NOW + 1;
    await store.reportFirstSeen(JDOE, clock, [], ended);
    expect((await store.board(JDOE, TODAY)).first_seen).toEqual({});
  });

  it('removes a text though the packs are down, or the node has left them', async () => {
    const first = await store.addNote(JDOE, ['c001'], 'hunter2');
    const second = await store.addNote(JDOE, ['c001'], 'hunter3');
    asked = [];
    cluster = null;
    clock += HOUR;
    const removed = { by: 'alice', at: clock, reason: 'A password' };
    expect(await store.removeText(ADMIN, first.id, ' A password ')).toEqual({
      ...first,
      text: '',
      outSince: null,
      removed,
    });
    cluster = new Set(['c002']);
    await store.removeText(ADMIN, second.id, 'A password');
    const { notes } = await store.host(ADMIN, 'c001');
    expect(notes.map((note) => note.text)).toEqual([null, null]);
    // The host's record alone has asked the packs.
    expect(asked).toEqual([ADMIN.authorization]);
  });

  it('of two removals at once, one passes and the other is told', async () => {
    const { id } = await store.addNote(JDOE, ['c001'], 'hunter2');
    const outcomes = await Promise.allSettled([
      store.removeText(ADMIN, id, 'A password'),
      store.removeText(caller('bob', 'admin'), id, 'A password'),
    ]);
    const [won, lost] = outcomes.sort((x, y) => (x.status < y.status ? -1 : 1));
    if (won?.status !== 'fulfilled' || lost?.status !== 'rejected') throw new Error('Not one each');
    expect(lost.reason).toMatchObject({
      kind: 'conflict',
      message: `Already removed by ${won.value.removed?.by}`,
    });
    const { entries } = await store.journal(ADMIN, everything);
    expect(entries.map((entry) => entry.kind)).toEqual(['removal', 'note']);
  });

  it('leaves the bytes to its caller, who has its audit line to print first', async () => {
    const { id } = await store.addNote(JDOE, ['c001'], 'hunter2');
    const forgetOverwritten = vi.fn(async () => {});
    const spied = storeOn({ ...repository, forgetOverwritten });
    await spied.removeText(ADMIN, id, 'A password');
    expect(await repository.hasRemovedText()).toBe(true);
    expect(forgetOverwritten).not.toHaveBeenCalled();
    await spied.forgetRemoved();
    expect(forgetOverwritten).toHaveBeenCalledTimes(1);
  });

  it('leaves no byte of a removed text in the files', async () => {
    const isInFiles = () =>
      readdirSync(dir).some((file) => readFileSync(join(dir, file)).includes('hunter2'));
    const { id } = await store.addNote(JDOE, nodes(300), 'hunter2 '.repeat(100));
    expect(isInFiles()).toBe(true);
    await store.removeText(ADMIN, id, 'A password');
    await store.forgetRemoved();
    expect(isInFiles()).toBe(false);
    expect(logs).toEqual([]);
  });

  it('gives back what it wrote, as the journal reads it', async () => {
    const record = { hosts: ['c002', 'c001'], action: ' Power reset ', text: ' Hung ', batches: 2 };
    const entry = await store.recordAction(JDOE, record);
    expect(entry).toMatchObject({ id: 'j-1', by: 'jdoe', at: NOW, action: 'Power reset' });
    const { entries } = await store.journal(JDOE, everything);
    expect(entries).toEqual([
      {
        id: 'j-1',
        kind: 'action',
        hosts: 'c[001-002]',
        action: 'Power reset',
        text: 'Hung',
        redacted: null,
        part: null,
        serial: null,
        ticket: null,
        plan: null,
        batches: 2,
        author: 'jdoe',
        created_at: iso(NOW),
      },
    ]);
    // On no host: a silence with no host matcher.
    await store.recordAction(JDOE, { hosts: [], action: 'Silence', text: '' });
    expect((await store.journal(JDOE, everything)).entries[0]).toMatchObject({ hosts: '' });
    expect((await store.thread(JDOE, [], 0)).entries).toEqual([]);
  });

  describe('the plans', () => {
    const SWAP: PlanInput = {
      kind: 'maintenance',
      hosts: ['c002', 'c001'],
      reason: ' PDU swap ',
      drainAt: NOW + HOUR,
      startsAt: NOW + 2 * HOUR,
      endsAt: NOW + 4 * HOUR,
      assignee: ' akim ',
    };
    const DRAIN: PlanInput = { ...SWAP, kind: 'drain' };

    /** Sets the plan as its worker would have left it. */
    const leave = (id: string, as: Partial<PlanRow>) =>
      repository.write(async (rows) => rows.savePlan({ ...(await rows.plan(id))!, ...as }));
    const running: Partial<PlanRow> = {
      state: 'running',
      drainRan: true,
      drained: ['c001'],
      maintained: ['c002', 'c001'],
    };
    const entriesOf = async (plan: string) =>
      (await store.journal(JDOE, { ...everything, plan })).entries;

    it('keeps a plan as it was asked, and gives it back', async () => {
      const plan = await store.plan(JDOE, { ...SWAP, hosts: ['c002', 'c001', 'c002'] });
      expect(plan).toMatchObject({
        ...SWAP,
        id: 'p-1',
        reason: 'PDU swap',
        assignee: 'akim',
        by: 'jdoe',
        createdAt: NOW,
        state: 'scheduled',
      });
      expect(await repository.plan('p-1')).toMatchObject(plan);
      expect((await store.plan(ALICE, { ...SWAP, hosts: ['c003'] })).id).toBe('p-2');
    });

    it('drains from now when the time to has passed', async () => {
      const plan = await store.plan(JDOE, { ...SWAP, drainAt: NOW - HOUR });
      expect(plan.drainAt).toBe(NOW);
    });

    it('shows a plan and its entries on the board, in the journal and on its nodes', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      await store.addNote(JDOE, ['c001'], 'Fan noisy');
      clock += 1;
      await store.cancelPlan(ALICE, id, ' Postponed ');
      const board = await store.board(AKIM, TODAY);
      expect(board.plans).toMatchObject([{ id, state: 'cancelled', reason: null, author: 'jdoe' }]);
      expect(board.last_updates).toMatchObject([
        { kind: 'plan', hosts: 'c[001-002]', action: 'cancelled', text: null },
      ]);
      expect((await store.board(JDOE, TODAY)).plans).toMatchObject([{ reason: 'PDU swap' }]);
      expect(await entriesOf(id)).toMatchObject([
        { action: 'cancelled', text: 'Postponed', author: 'alice', plan: id },
        { action: 'created', text: 'PDU swap', author: 'jdoe', plan: id },
      ]);
      const { entries } = await store.thread(JDOE, ['c002'], 0);
      expect(entries.map((entry) => entry.plan)).toEqual([id, id]);
      // A host that left has a record though its plan is all there was on it.
      cluster = new Set(['c001']);
      expect((await store.host(JDOE, 'c002')).host).toBe('c002');
    });

    it('a board has the plans that were over less than 7 days ago', async () => {
      const over = await store.plan(JDOE, SWAP);
      const cancelled = await store.plan(JDOE, { ...SWAP, hosts: ['c003'] });
      await leave(over.id, { state: 'ended' });
      const shown = async () => (await store.board(JDOE, TODAY)).plans.map((plan) => plan.id);
      clock = SWAP.endsAt + 7 * DAY;
      // It was planned until then, and was cancelled before.
      await leave(cancelled.id, { state: 'cancelled', cancelledAt: NOW });
      expect(await shown()).toEqual([over.id]);
      clock += 1;
      expect(await shown()).toEqual([]);
    });

    it('reads the plans in as many statements, whatever they hold', async () => {
      const read = async () => (await statementsOf(() => store.board(JDOE, TODAY))).length;
      await store.plan(JDOE, { ...SWAP, hosts: ['c001'] });
      const one = await read();
      await store.plan(JDOE, { ...SWAP, hosts: nodes(300).slice(1) });
      await store.plan(JDOE, { ...SWAP, hosts: nodes(400).slice(300) });
      expect(await read()).toBe(one);
    });

    it('of two plans at once on one node, one is taken', async () => {
      const [won, lost] = (
        await Promise.allSettled([store.plan(JDOE, SWAP), store.plan(ALICE, SWAP)])
      ).sort((a, b) => (a.status < b.status ? -1 : 1));
      expect(won).toMatchObject({ status: 'fulfilled', value: { id: 'p-1' } });
      expect(lost).toMatchObject({
        reason: {
          kind: 'conflict',
          message: 'c002 is in "PDU swap" from 2026-12-11 10:00 to 13:00 UTC.',
        },
      });
      expect(await count('plans')).toBe(1);
    });

    it('takes the nodes of a cancelled plan that has not brought them back yet', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      await leave(id, { drainRan: true, drained: ['c001'] });
      await store.cancelPlan(JDOE, id, 'Postponed');
      expect((await store.plan(ALICE, SWAP)).id).toBe('p-2');
    });

    it("asks Slurm with the writer's login for a Drain only plan alone", async () => {
      await store.plan(JDOE, SWAP);
      await store.plan(JDOE, { ...SWAP, kind: 'update', hosts: ['c003'] });
      expect([asked, askedSlurm]).toEqual([['Basic jdoe', 'Basic jdoe'], []]);
      const later = { startsAt: NOW + 5 * HOUR, drainAt: NOW + 5 * HOUR, endsAt: NOW + 6 * HOUR };
      const refused = store.plan(ALICE, { ...DRAIN, ...later, hosts: ['c003', 'c004'] });
      expect(await failure(refused)).toMatchObject({
        kind: 'invalid',
        message: 'None of them is a Slurm node.',
      });
      // One is enough.
      await store.plan(ALICE, { ...DRAIN, ...later, hosts: ['c001', 'c003'] });
      expect(askedSlurm).toEqual(['Basic alice', 'Basic alice']);
    });

    it('takes no Drain only plan when Slurm does not answer, nor any with no host list', async () => {
      slurm = null;
      const drain = await failure(store.plan(JDOE, DRAIN));
      expect(drain).toBeInstanceOf(NoInventory);
      expect(drain).toMatchObject({
        message: 'BBUI cannot read the Slurm nodes. Try again later.',
      });
      await store.plan(JDOE, SWAP);
      cluster = null;
      const other = store.plan(JDOE, { ...SWAP, hosts: ['c003'] });
      expect(await failure(other)).toBeInstanceOf(NoInventory);
    });

    it('asks the packs before the write, never during it', async () => {
      const steps: string[] = [];
      const spied = createServerStore({
        repository: {
          ...repository,
          async write(work) {
            steps.push('write');
            const result = await repository.write(work);
            steps.push('written');
            return result;
          },
        },
        inventory: {
          async knows() {
            steps.push('hosts');
            return () => true;
          },
        },
        plans: {
          isRun: true,
          async slurmNodes() {
            steps.push('slurm');
            return new Set(['c001']);
          },
        },
        now: () => clock,
      });
      const { id } = await spied.plan(JDOE, DRAIN);
      expect(steps).toEqual(['hosts', 'slurm', 'write', 'written']);
      steps.length = 0;
      await spied.cancelPlan(JDOE, id, 'Postponed');
      expect(steps).toEqual(['write', 'written']);
    });

    it('a refused plan leaves no row, and asks nothing for a viewer or no node', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      const before = [await count('plans'), await count('entries'), await store.revision()];
      asked = [];
      const free = { ...SWAP, hosts: ['c003'] };
      const refusals: [string, Promise<unknown>][] = [
        ['forbidden', store.plan(AKIM, free)],
        ['invalid', store.plan(JDOE, { ...DRAIN, hosts: [] })],
        ['unknown', store.plan(JDOE, { ...free, hosts: ['nope'] })],
        ['invalid', store.plan(JDOE, { ...free, startsAt: NOW })],
        ['conflict', store.plan(JDOE, SWAP)],
        ['invalid', store.cancelPlan(JDOE, id, ' ')],
        ['unknown', store.cancelPlan(JDOE, 'nope', 'Postponed')],
        ['conflict', store.endPlan(JDOE, id, 'Done early')],
        ['conflict', store.startPlan(JDOE, id)],
      ];
      for (const [kind, writing] of refusals)
        expect(await failure(writing)).toMatchObject({ kind });
      expect([await count('plans'), await count('entries'), await store.revision()]).toEqual(
        before
      );
      expect([asked.length, askedSlurm]).toEqual([3, []]);
    });

    it('refuses a node set that it could not read back', async () => {
      const hosts = expand('cluster-a-compute[00001-15000],cluster-a-compute[15001-29999]');
      cluster = new Set(hosts);
      expect(await failure(store.plan(JDOE, { ...SWAP, hosts }))).toMatchObject({
        kind: 'invalid',
        message: 'The node set has names that are too long',
      });
      expect(asked).toEqual([]);
    });

    it('a cancel before the drain has nothing to bring back', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      clock += HOUR / 2;
      expect(await store.cancelPlan(ALICE, id, 'Postponed')).toMatchObject({
        state: 'cancelled',
        cancelledAt: clock,
        endsAt: SWAP.endsAt,
      });
      expect(await repository.plan(id)).toMatchObject({
        state: 'cancelled',
        cancelledAt: clock,
        returning: false,
        returningAt: null,
      });
    });

    it.each<[string, Partial<PlanRow>]>([
      ['once its drain ran', { drainRan: true, drained: ['c001'], drainEnded: NOW + HOUR }],
      ['when it waits, its drain having run', { state: 'waiting', drainRan: true }],
      // The worker closes it first: the nodes that it took by then come back too.
      ['while a step is under way', { step: { name: 'drain', at: NOW } }],
    ])('a cancel %s opens its return, and keeps what the worker wrote', async (_, left) => {
      const { id } = await store.plan(JDOE, SWAP);
      const work = new Map([['c001', { job: 'a1b2', note: null }]]);
      await leave(id, { ...left, work });
      clock += 2 * HOUR;
      await store.cancelPlan(JDOE, id, 'Postponed');
      expect(await repository.plan(id)).toMatchObject({
        ...left,
        work,
        state: 'cancelled',
        cancelledAt: clock,
        returning: true,
        returningAt: clock,
      });
    });

    it('a cancel with nothing to bring back frees the plans that waited for it', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      const next = await store.plan(JDOE, {
        ...SWAP,
        hosts: ['c001'],
        drainAt: SWAP.endsAt,
        startsAt: SWAP.endsAt + HOUR,
        endsAt: SWAP.endsAt + 2 * HOUR,
      });
      const last = await store.plan(JDOE, {
        ...SWAP,
        hosts: ['c001'],
        drainAt: next.endsAt,
        startsAt: next.endsAt + HOUR,
        endsAt: next.endsAt + 2 * HOUR,
      });
      const freedAt = async () => (await repository.plan(next.id))!.freedAt;
      // It waits for no plan to come.
      await store.cancelPlan(JDOE, last.id, 'Postponed');
      expect(await freedAt()).toBeNull();
      // The end of the first one has passed: the next one waits for it.
      await leave(id, { state: 'waiting', startsAt: NOW - 1, endsAt: NOW });
      await store.cancelPlan(JDOE, id, 'Postponed');
      expect(await freedAt()).toBe(NOW);
    });

    it('nor does a cancel free them before its return', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      const next = await store.plan(JDOE, {
        ...SWAP,
        drainAt: SWAP.endsAt,
        startsAt: SWAP.endsAt + HOUR,
        endsAt: SWAP.endsAt + 2 * HOUR,
      });
      await leave(id, { state: 'waiting', drainRan: true, startsAt: NOW - 1, endsAt: NOW });
      await store.cancelPlan(JDOE, id, 'Postponed');
      expect((await repository.plan(next.id))!.freedAt).toBeNull();
    });

    it('End now moves the end and opens the return, once', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      await leave(id, running);
      clock += 3 * HOUR;
      const revision = await store.revision();
      const ended = await store.endPlan(ALICE, id, ' Done early ');
      expect(await store.revision()).toBe(revision + 1);
      const now = { ...running, endsAt: clock, returning: true, cancelledAt: null };
      expect(ended).toMatchObject(now);
      expect(await repository.plan(id)).toMatchObject({ ...now, returningAt: null });
      expect((await entriesOf(id))[0]).toMatchObject({
        kind: 'plan',
        action: 'end now',
        hosts: 'c[001-002]',
        text: 'Done early',
        author: 'alice',
        created_at: iso(clock),
      });
      expect(await failure(store.endPlan(JDOE, id, 'Again'))).toMatchObject({
        kind: 'conflict',
        message: `Plan ${id} is already ending.`,
      });
    });

    it('End now leaves an end that has passed, so that its return says how late it is', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      await leave(id, running);
      clock = SWAP.endsAt + 74 * 60_000;
      expect(await store.endPlan(ALICE, id, 'Done')).toMatchObject({ endsAt: SWAP.endsAt });
      expect(await repository.plan(id)).toMatchObject({
        endsAt: SWAP.endsAt,
        returning: true,
        returningAt: null,
      });
    });

    it('Start now moves what was missed to now, and keeps a drain that ran', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      const drained = { drainRan: true, drained: ['c001'], drainEnded: NOW + HOUR };
      await leave(id, { state: 'waiting', ...drained });
      clock += 3 * HOUR;
      await store.startPlan(ALICE, id);
      expect(await repository.plan(id)).toMatchObject({
        ...drained,
        state: 'scheduled',
        drainAt: SWAP.drainAt,
        startsAt: clock,
        endsAt: SWAP.endsAt,
      });
      await leave(id, { state: 'waiting' });
      clock = SWAP.endsAt;
      expect(await failure(store.startPlan(ALICE, id))).toMatchObject({
        kind: 'conflict',
        message: `The end of plan ${id} has passed: it cannot be started.`,
      });
    });

    it('with no worker, takes no plan and starts none, but cancels and ends', async () => {
      const [first, second] = [
        await store.plan(JDOE, SWAP),
        await store.plan(JDOE, { ...SWAP, hosts: ['c003'] }),
      ];
      await leave(first.id, { state: 'waiting' });
      await leave(second.id, { state: 'running' });
      asked = [];
      const still = storeOn(repository, false);
      // The role comes first.
      expect(await failure(still.plan(AKIM, SWAP))).toMatchObject({ kind: 'forbidden' });
      expect(await failure(still.startPlan(AKIM, first.id))).toMatchObject({ kind: 'forbidden' });
      expect(await failure(still.plan(JDOE, DRAIN))).toBeInstanceOf(NoWorker);
      expect(await failure(still.startPlan(JDOE, first.id))).toBeInstanceOf(NoWorker);
      expect([asked, askedSlurm]).toEqual([[], []]);
      expect((await still.cancelPlan(JDOE, first.id, 'Postponed')).state).toBe('cancelled');
      expect((await still.endPlan(JDOE, second.id, 'Done early')).returning).toBe(true);
    });

    it('is changed though the packs are down', async () => {
      const { id } = await store.plan(JDOE, SWAP);
      cluster = null;
      expect((await store.cancelPlan(JDOE, id, 'Postponed')).state).toBe('cancelled');
    });
  });
});
