// The store's contract: what any store answers to the operations of operations.ts, as the lab's
// accounts call them. src/sim/store.test.ts runs it on the simulated store,
// server/http/store.test.ts over HTTP on SQLite, and server/db/pg/contract.pg.ts on PostgreSQL. The
// plans and the silence links have a suite each, which a store without them leaves out. It reads no
// clock of its own: every time comes from the harness.
import { beforeEach, describe, expect, it } from 'vitest';
import type { JournalQuery } from '../data/model';
import { expand, fold } from '../data/nodeset';
import type { PlanInput } from '../data/plans';
import type { ActionRecord } from '../data/runAction';
import type { Identity } from '../data/source';
import { NOTE_LINE_END } from '../data/validate';
import type { BbuiBoard } from '../data/wire';
import { NO_FIELDS } from './entries';
import { StoreError, type RefusalKind } from './errors';
import type {
  Awaitable,
  PlanOperations,
  SilenceLinkOperations,
  StoreOperations,
} from './operations';

/**
 * One store to run the suite on, made fresh for each case. The store's worker does not run during
 * a case (a store that runs one pauses it for the suite), so nothing ends a claim on the `free`
 * nodes mid-case.
 */
export interface StoreHarness {
  /** The store's clock, ms: the time a write made now is stamped with. */
  now(): number;
  /** The store's operations as `who`. */
  as(who: Identity): StoreOperations;
  /** At least three Slurm nodes the store knows, named by no claim, plan or entry. */
  free: string[];
  /** A node the store does not know. */
  unknown: string;
}

/** One store that also keeps plans, to run their suite on. */
export interface PlanHarness extends StoreHarness {
  as(who: Identity): StoreOperations & PlanOperations;
  /** A node the store knows that is not a Slurm node, named by no claim, plan or entry. */
  notSlurm: string;
  /** Leaves the plan as if the store's worker had been stopped until 16 minutes after its drain. */
  miss(id: string): Awaitable<void>;
}

/** One store that also keeps silence links, to run their suite on. */
export interface SilenceLinkHarness extends StoreHarness {
  as(who: Identity): StoreOperations & SilenceLinkOperations;
  /** Makes a silence Alertmanager keeps, on these nodes, and gives its id. */
  silence(hosts: string[]): Awaitable<string>;
}

// The lab's accounts: an admin, two operators and a viewer.
const ALICE: Identity = { user: 'alice', role: 'admin' };
const JDOE: Identity = { user: 'jdoe', role: 'operator' };
const MLEFEVRE: Identity = { user: 'mlefevre', role: 'operator' };
const AKIM: Identity = { user: 'akim', role: 'viewer' };

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 86_400_000;

// The wire's time format.
const iso = (at: number) => new Date(at).toISOString();

// "2026-12-11 10:00": a minute in UTC, as the store words a plan's window.
const minute = (at: number) => iso(at).slice(0, 16).replace('T', ' ');

// "from 2026-12-11 10:00 to 11:00 UTC": the end gives its date only on another day.
function utcWindow(from: number, to: number): string {
  const [start, end] = [minute(from), minute(to)];
  return `from ${start} to ${end.slice(0, 10) === start.slice(0, 10) ? end.slice(11) : end} UTC`;
}

/** What a call is refused with, the same for a throw and a rejection. Another error is no refusal. */
async function refusal(call: () => unknown): Promise<{ kind: RefusalKind; message: string }> {
  try {
    await call();
  } catch (e) {
    if (e instanceof StoreError) return { kind: e.kind, message: e.message };
    throw e;
  }
  throw new Error('The store took a call it must refuse.');
}

// The refusals expected, by kind.
const refused = (kind: RefusalKind) => (message: string) => ({ kind, message });
const invalid = refused('invalid');
const unknown = refused('unknown');
const conflict = refused('conflict');
/** What the viewer is told, whatever they asked that a viewer may not. */
const TOO_LOW = refused('forbidden')('operator level needed, akim is viewer');

/** The store's clock just before and just after a write: the times it stamps lie between. */
interface Span {
  from: number;
  to: number;
}

// Checks that a time, ms, lies in the span.
function inSpan(at: number, span: Span): void {
  expect(at).toBeGreaterThanOrEqual(span.from);
  expect(at).toBeLessThanOrEqual(span.to);
}

// Checks that a time the store wrote lies in the span, and gives it back for the record expected.
function within(at: string | undefined, span: Span): string | undefined {
  inSpan(at === undefined ? NaN : Date.parse(at), span);
  return at;
}

// What nobody may read once it is removed.
const SECRET = 'BMC password: hunter2';

// What a journal entry's own id must look like, when the write gave another id (a plan's) or none.
const JOURNAL_ID = /^j-\d+$/;

// A query of the journal from `since` that filters nothing more, with `q` on top.
const query = (since: number, q: Partial<JournalQuery> = {}): JournalQuery => ({
  text: '',
  chip: null,
  hosts: [],
  by: null,
  plan: null,
  since,
  offset: 0,
  limit: 50,
  ...q,
});

// A maintenance of `hosts` an hour from `now`, for an hour, drained at its start.
const pduSwap = (now: number, hosts: string[]): PlanInput => ({
  kind: 'maintenance',
  hosts,
  reason: 'PDU swap',
  drainAt: now + HOUR,
  startsAt: now + HOUR,
  endsAt: now + 2 * HOUR,
  assignee: 'jdoe',
});

// The board of `who`, today being midnight UTC of the store's day.
async function readBoard(h: StoreHarness, who: StoreOperations) {
  const now = h.now();
  return who.board(now - (now % DAY));
}

// The last update of a node on a board: the entry whose nodes hold it.
const updateOf = (board: BbuiBoard, name: string) =>
  board.last_updates.find((e) => expand(e.hosts).includes(name));

// Runs a write, and gives what it gave with the store's clock around it.
async function timed<T>(h: StoreHarness, write: () => Awaitable<T>): Promise<[T, Span]> {
  const from = h.now();
  const value = await write();
  return [value, { from, to: h.now() }];
}

// Runs the writes in turn, and gives the names of those that left the revision where it was.
async function unmoved(
  revision: () => Promise<number>,
  writes: [string, () => Awaitable<unknown>][]
): Promise<string[]> {
  const stuck: string[] = [];
  for (const [what, write] of writes) {
    const before = await revision();
    await write();
    if ((await revision()) <= before) stuck.push(what);
  }
  return stuck;
}

/** Registers the suite under `name`; `harness` gives a fresh store for each case. */
export function storeContract(name: string, harness: () => Awaitable<StoreHarness>): void {
  describe(name, () => {
    let h: StoreHarness;
    let a: string;
    let b: string;
    let c: string;
    let admin: StoreOperations;
    let op: StoreOperations;
    let other: StoreOperations;
    let viewer: StoreOperations;

    beforeEach(async () => {
      h = await harness();
      [a, b, c] = h.free;
      admin = h.as(ALICE);
      op = h.as(JDOE);
      other = h.as(MLEFEVRE);
      viewer = h.as(AKIM);
    });

    const boardOf = (who: StoreOperations) => readBoard(h, who);
    const revision = async () => (await boardOf(op)).revision;
    const during = <T>(write: () => Awaitable<T>) => timed(h, write);

    it("a note on several nodes is one note, on each node's record", async () => {
      const [id, span] = await during(() => op.addNote([a, b], '  Fan noisy  '));
      expect(id).toMatch(/^n-\d+$/);
      for (const name of [a, b]) {
        const [note] = (await op.host(name)).notes;
        expect(note).toEqual({
          id,
          hosts: fold([a, b]),
          text: 'Fan noisy',
          redacted: null,
          author: 'jdoe',
          created_at: within(note?.created_at, span),
        });
      }
    });

    it('keeps the lines of a note, in the host and in the journal', async () => {
      const text = 'Fan 3 noisy\n\nto watch until Monday';
      const [id, span] = await during(() => op.addNote([a], ` ${text}\n`));
      expect((await op.host(a)).notes[0]).toMatchObject({ id, text });
      const { entries } = await op.journal(query(span.from, { hosts: [a] }));
      expect(entries.map((e) => e.text)).toEqual([text]);
      // The search field has one line: a line break is found as a space.
      const found = await op.journal(query(span.from, { hosts: [a], text: 'noisy to watch' }));
      expect(found.entries.map((e) => e.text)).toEqual([text]);
    });

    it('refuses a note on no node, an unknown node, a blank text, a carriage return, a tab or 1001 characters, and writes nothing', async () => {
      const before = await revision();
      const { notes } = await op.host(a);
      expect(await refusal(() => op.addNote([], 'Fan noisy'))).toEqual(
        invalid('A note needs a node.')
      );
      expect(await refusal(() => op.addNote([a, h.unknown], 'Fan noisy'))).toEqual(
        unknown(`${h.unknown} is not in the inventory`)
      );
      expect(await refusal(() => op.addNote([a], '   '))).toEqual(invalid('A note is required.'));
      expect(await refusal(() => op.addNote([a], 'Fan\r\nnoisy'))).toEqual(invalid(NOTE_LINE_END));
      expect(await refusal(() => op.addNote([a], 'Fan\tnoisy'))).toEqual(
        invalid('No control character (tab, escape…) in a note.')
      );
      expect(await refusal(() => op.addNote([a], 'x'.repeat(1001)))).toEqual(
        invalid('At most 1000 characters: this note has 1001.')
      );
      expect(await revision()).toBe(before);
      expect((await op.host(a)).notes).toEqual(notes);
    });

    it('keeps a logbook entry trimmed, a blank field as null', async () => {
      const [id, span] = await during(() =>
        op.addLogbookEntry(a, {
          text: ' DIMM B2 swapped ',
          part: ' DIMM ',
          serial: ' ',
          ticket: null,
        })
      );
      expect(id).toMatch(/^l-\d+$/);
      const [entry] = (await op.host(a)).logbook;
      expect(entry).toEqual({
        id,
        text: 'DIMM B2 swapped',
        redacted: null,
        part: 'DIMM',
        serial: null,
        ticket: null,
        author: 'jdoe',
        created_at: within(entry?.created_at, span),
      });
    });

    it('refuses a blank entry and a part of 101 characters, naming the field', async () => {
      expect(await refusal(() => op.addLogbookEntry(a, { text: '  ', ...NO_FIELDS }))).toEqual(
        invalid('An entry is required.')
      );
      const part = 'x'.repeat(101);
      expect(
        await refusal(() => op.addLogbookEntry(a, { ...NO_FIELDS, text: 'DIMM swapped', part }))
      ).toEqual(invalid('At most 100 characters: this part has 101.'));
    });

    it('records an action with its reason and its batches, and an action on no node', async () => {
      const record = { hosts: [a, b], action: 'Power reset', text: 'Hung', batches: 2 };
      const [id, span] = await during(() => op.recordAction(record));
      expect(id).toMatch(JOURNAL_ID);
      const { entries } = await op.journal(query(span.from, { hosts: [a] }));
      expect(entries).toEqual([
        {
          id,
          kind: 'action',
          hosts: fold([a, b]),
          action: 'Power reset',
          text: 'Hung',
          redacted: null,
          ...NO_FIELDS,
          plan: null,
          batches: 2,
          author: 'jdoe',
          created_at: within(entries[0]?.created_at, span),
        },
      ]);
      // A silence with no host matcher.
      const [none, noneSpan] = await during(() =>
        op.recordAction({ hosts: [], action: 'Silence', text: 'Network cut' })
      );
      expect(none).toMatch(JOURNAL_ID);
      const found = (await op.journal(query(noneSpan.from))).entries.find((e) => e.id === none);
      expect(found).toEqual({
        id: none,
        kind: 'action',
        hosts: '',
        action: 'Silence',
        text: 'Network cut',
        redacted: null,
        ...NO_FIELDS,
        plan: null,
        author: 'jdoe',
        created_at: within(found?.created_at, noneSpan),
      });
    });

    it('keeps the name and the reason of an action trimmed', async () => {
      const [id, span] = await during(() =>
        op.recordAction({ hosts: [a], action: ' Power reset\n', text: ' Hung ' })
      );
      const [entry] = (await op.journal(query(span.from, { hosts: [a] }))).entries;
      expect([entry?.id, entry?.action, entry?.text]).toEqual([id, 'Power reset', 'Hung']);
    });

    it('refuses an action with no name, one of 101 characters or with a control character, no batch, or more batches than nodes', async () => {
      const before = await revision();
      const refusedWith = (change: Partial<ActionRecord>) =>
        refusal(() => op.recordAction({ hosts: [a], action: 'Resume', text: '', ...change }));
      expect(await refusedWith({ action: ' ' })).toEqual(invalid('An action name is required.'));
      expect(await refusedWith({ action: 'x'.repeat(101) })).toEqual(
        invalid('At most 100 characters: this action name has 101.')
      );
      expect(await refusedWith({ action: 'Power\0reset' })).toEqual(
        invalid('No control character (tab, escape…) in an action name.')
      );
      for (const batches of [0, -1, 1.5, 2]) {
        expect(await refusedWith({ batches }), String(batches)).toEqual(
          invalid(
            'An action goes in a whole number of batches, 1 or more, with a node at least in each.'
          )
        );
      }
      expect(await revision()).toBe(before);
    });

    it('a return is in back with its time out, titled by the logbook written meanwhile', async () => {
      const outSince = h.now() - HOUR;
      await op.addLogbookEntry(a, { text: 'PSU swapped', ...NO_FIELDS });
      const [id, span] = await during(() =>
        op.recordAction({ hosts: [a], action: 'End maintenance', text: 'PSU fixed', outSince })
      );
      const back = (await boardOf(op)).back.find((e) => e.id === id);
      expect(back).toEqual({
        id,
        kind: 'action',
        hosts: a,
        action: 'End maintenance',
        author: 'jdoe',
        created_at: within(back?.created_at, span),
        out_since: iso(outSince),
        text: 'PSU fixed',
        title: 'PSU swapped',
      });
    });

    it('a return titled by a note of several lines has a title of one line', async () => {
      const outSince = h.now() - HOUR;
      await op.addNote([a], 'fan swapped\n\nto watch');
      const id = await op.recordAction({ hosts: [a], action: 'Resume', text: 'ok', outSince });
      const back = (await boardOf(op)).back.find((e) => e.id === id);
      expect(back?.title).toBe('fan swapped to watch');
    });

    it('an action whose time out has not come is kept, its time unknown', async () => {
      const action = 'End maintenance';
      const outOf = async (id: string) =>
        (await boardOf(op)).back.find((e) => e.id === id)?.out_since;
      const now = h.now();
      const ahead = { hosts: [a], action, text: 'PSU fixed', outSince: now + HOUR };
      expect(await outOf(await op.recordAction(ahead))).toBeNull();
      // Now has come.
      expect(await outOf(await op.recordAction({ ...ahead, outSince: now }))).toBe(iso(now));
    });

    it("takes the free nodes, and another's only with take over", async () => {
      const since = h.now();
      const { claims: before } = await boardOf(op);
      const isNew = (claim: { id: string }) => !before.some((old) => old.id === claim.id);
      const [took, span] = await during(() => op.claim([a, b], false));
      expect(took).toEqual([a, b]);
      const taken = (await boardOf(op)).claims.filter(isNew);
      const mine = taken[0]?.id;
      expect(mine).toMatch(/^c-\d+$/);
      expect(taken).toEqual([
        { id: mine, hosts: fold([a, b]), user: 'jdoe', since: within(taken[0]?.since, span) },
      ]);

      expect(await other.claim([a], false)).toEqual([]);
      expect(await other.claim([a, c], true)).toEqual([a, c]);
      const { claims } = await boardOf(op);
      expect(claims.find((claim) => claim.id === mine)?.hosts).toBe(b);
      const theirs = claims.filter((claim) => isNew(claim) && claim.id !== mine);
      expect(theirs.map((claim) => [claim.user, claim.hosts])).toEqual([
        ['mlefevre', fold([a, c])],
      ]);
      const { entries } = await op.journal(query(since, { hosts: [a] }));
      expect(entries.map((e) => e.action)).toEqual(['take over', 'take']);
    });

    it('a claim with nothing left to take writes nothing', async () => {
      expect(await op.claim([a], false)).toEqual([a]);
      const before = await revision();
      expect(await op.claim([a], false)).toEqual([]);
      expect(await revision()).toBe(before);
    });

    it('a claim on no node takes nothing, and is no refusal', async () => {
      const before = await revision();
      expect(await op.claim([], false)).toEqual([]);
      expect(await op.claim([], true)).toEqual([]);
      expect(await revision()).toBe(before);
    });

    it("releases the user's own nodes, and refuses none, no claim and another's", async () => {
      await op.claim([a], false);
      await other.claim([b], false);
      expect(await refusal(() => op.release([]))).toEqual(invalid('A release needs a node.'));
      expect(await refusal(() => op.release([c]))).toEqual(
        conflict(`${c} is not assigned to anyone.`)
      );
      expect(await refusal(() => op.release([b]))).toEqual(
        conflict(`${b} is assigned to mlefevre, not to jdoe.`)
      );

      const [, span] = await during(() => op.release([a, b]));
      expect((await op.host(a)).claim).toBe(null);
      expect((await op.host(b)).claim?.user).toBe('mlefevre');
      const [entry] = (await op.journal(query(span.from, { hosts: [a] }))).entries;
      expect(entry?.id).toMatch(JOURNAL_ID);
      expect(entry).toEqual({
        id: entry?.id,
        kind: 'claim',
        hosts: a,
        action: 'release',
        text: '',
        redacted: null,
        ...NO_FIELDS,
        plan: null,
        author: 'jdoe',
        created_at: within(entry?.created_at, span),
      });
    });

    it('marks the visit now', async () => {
      const [at, span] = await during(() => op.markRead());
      inSpan(at, span);
      expect((await boardOf(op)).me).toEqual({ user: 'jdoe', last_visit: iso(at) });
    });

    it("counts what others wrote since the last visit, not the user's own", async () => {
      const notes = async () => (await boardOf(op)).since_last_visit.notes;
      const before = await notes();
      await other.addNote([a], 'Checked fan');
      expect(await notes()).toBe(before + 1);
      await op.addNote([a], 'Fan noisy');
      expect(await notes()).toBe(before + 1);
    });

    it('counts the maintenances that others started since the last visit', async () => {
      const before = (await boardOf(op)).since_last_visit;
      const start = { hosts: [a], action: 'Start maintenance', text: 'PSU' };
      await other.recordAction(start);
      await other.recordAction({ ...start, action: 'Take out of production' });
      await other.recordAction({ ...start, action: 'End maintenance' });
      await op.recordAction(start);
      expect((await boardOf(op)).since_last_visit).toEqual({
        notes: before.notes,
        maintenances: before.maintenances + 2,
      });
    });

    it('keeps the first time a signal was seen', async () => {
      const now = h.now();
      const key = `${a}|slurm:drain:fan`;
      await op.reportFirstSeen(now - 5 * MINUTE, [key]);
      expect((await boardOf(op)).first_seen[key]).toBe(iso(now - 5 * MINUTE));
      await op.reportFirstSeen(now, [key]);
      expect((await boardOf(op)).first_seen[key]).toBe(iso(now - 5 * MINUTE));
    });

    // Over HTTP a report has 5,000 at most: the last ones of a large outage count too.
    it('keeps the time of every signal, however many', async () => {
      const now = h.now();
      const keys = Array.from({ length: 5001 }, (_, i) => `${a}|slurm:drain:fan ${i}`);
      await op.reportFirstSeen(now - HOUR, keys);
      const before = await revision();
      await op.reportFirstSeen(now, keys);
      const seen = (await boardOf(op)).first_seen;
      expect(keys.filter((key) => seen[key] !== iso(now - HOUR))).toEqual([]);
      expect(await revision()).toBe(before);
      const ended = keys.map((key) => ({ key, at: now }));
      await op.reportFirstSeen(now, [], ended);
      const left = (await boardOf(op)).first_seen;
      expect(keys.filter((key) => key in left)).toEqual([]);
    });

    it('a signal that ended is seen anew the next time it comes', async () => {
      const now = h.now();
      const key = `${a}|check:ssh`;
      await op.reportFirstSeen(now - 7 * HOUR, [key]);
      await op.reportFirstSeen(now, [], [{ key, at: now - 6 * HOUR }]);
      expect((await boardOf(op)).first_seen).not.toHaveProperty([key]);
      await op.reportFirstSeen(now, [key]);
      expect((await boardOf(op)).first_seen[key]).toBe(iso(now));
    });

    it('a signal does not end by data older than itself, nor when it is shown too', async () => {
      const now = h.now();
      const key = `${a}|check:ssh`;
      const since = now - 5 * MINUTE;
      await op.reportFirstSeen(since, [key]);
      const before = await revision();
      await op.reportFirstSeen(now, [], [{ key, at: since - 1 }]);
      await op.reportFirstSeen(now, [], [{ key: `${b}|check:ssh`, at: now }]);
      await op.reportFirstSeen(now, [key], [{ key, at: now }]);
      expect((await boardOf(op)).first_seen[key]).toBe(iso(since));
      expect(await revision()).toBe(before);
    });

    it('a report of held keys only keeps their times, and brings none back', async () => {
      const now = h.now();
      const [lasts, ended] = [`${a}|check:ssh`, `${b}|check:ssh`];
      await op.reportFirstSeen(now - HOUR, [lasts, ended]);
      await op.reportFirstSeen(now, [lasts], [{ key: ended, at: now }]);
      const before = await revision();
      await op.reportFirstSeen(now, [lasts, ended], [], true);
      const seen = (await boardOf(op)).first_seen;
      expect([seen[lasts], seen[ended]]).toEqual([iso(now - HOUR), undefined]);
      expect(await revision()).toBe(before);
    });

    it('a signal that is not sent, and not said to have ended, keeps its time', async () => {
      const now = h.now();
      const key = `${a}|check:ssh`;
      await op.reportFirstSeen(now - HOUR, [key]);
      await op.reportFirstSeen(now, []);
      await op.reportFirstSeen(now, [key]);
      expect((await boardOf(op)).first_seen[key]).toBe(iso(now - HOUR));
    });

    it('a signal seen later than now is seen now', async () => {
      const key = `${a}|slurm:drain:fan`;
      const [, span] = await during(() => op.reportFirstSeen(h.now() + HOUR, [key]));
      within((await boardOf(op)).first_seen[key], span);
    });

    it('refuses a signal whose key has a null character', async () => {
      const now = h.now();
      const before = await revision();
      const key = `${a}|slurm:drain:fan`;
      expect(await refusal(() => op.reportFirstSeen(now, [key, `${b}|slurm:drain:f\0n`]))).toEqual(
        invalid('The key of a signal cannot hold a null character.')
      );
      expect(await refusal(() => op.reportFirstSeen(now, [key], [{ key: '\0', at: now }]))).toEqual(
        invalid('The key of a signal cannot hold a null character.')
      );
      expect(await revision()).toBe(before);
      // The others pass: a key carries a Slurm reason, and one odd reason must not drop the report.
      const odd = `${a}|slurm:drain:fan\t\u001b[31m\nnoisy`;
      await op.reportFirstSeen(now, [odd]);
      expect((await boardOf(op)).first_seen[odd]).toBe(iso(now));
    });

    it('every write moves the revision', async () => {
      const secret = await op.addNote([a], SECRET);
      const stuck = await unmoved(revision, [
        ['removal', () => admin.removeText(secret, 'It held a password')],
        ['note', () => op.addNote([a], 'Fan noisy')],
        ['logbook entry', () => op.addLogbookEntry(a, { text: 'Fan swapped', ...NO_FIELDS })],
        ['action', () => op.recordAction({ hosts: [a], action: 'Power reset', text: 'Hung' })],
        ['claim', () => op.claim([a], false)],
        ['release', () => op.release([a])],
        ['visit', () => op.markRead()],
      ]);
      expect(stuck).toEqual([]);
    });

    it('the journal finds by text, node, chip, author and plan, newest first, a page at a time', async () => {
      const since = h.now();
      await op.addNote([a], 'Fan noisy');
      await op.addLogbookEntry(b, { ...NO_FIELDS, text: 'Fan swapped', serial: 'SN-42' });
      await other.addNote([c], 'Checked fan');
      const found = async (q: Partial<JournalQuery>) => {
        const page = await op.journal(query(since, q));
        return { total: page.total, texts: page.entries.map((e) => e.text) };
      };
      const all = ['Checked fan', 'Fan swapped', 'Fan noisy'];
      expect(await found({})).toEqual({ total: 3, texts: all });
      expect(await found({ text: 'fan' })).toEqual({ total: 3, texts: all });
      expect(await found({ text: 'sn-42' })).toEqual({ total: 1, texts: ['Fan swapped'] });
      expect(await found({ text: b })).toEqual({ total: 1, texts: ['Fan swapped'] });
      expect(await found({ chip: 'logbook' })).toEqual({ total: 1, texts: ['Fan swapped'] });
      expect(await found({ chip: 'notes' })).toEqual({
        total: 2,
        texts: ['Checked fan', 'Fan noisy'],
      });
      expect(await found({ by: 'mlefevre' })).toEqual({ total: 1, texts: ['Checked fan'] });
      expect(await found({ hosts: [a] })).toEqual({ total: 1, texts: ['Fan noisy'] });
      // None of them belongs to a plan.
      expect(await found({ plan: 'p-999999' })).toEqual({ total: 0, texts: [] });
      expect(await found({ offset: 1, limit: 1 })).toEqual({ total: 3, texts: ['Fan swapped'] });
      expect((await op.journal(query(since))).authors).toEqual(['jdoe', 'mlefevre']);
    });

    it('the thread of nodes since a time, oldest first', async () => {
      const since = h.now();
      await op.addNote([a], 'first');
      await op.addNote([a, b], 'second');
      await op.addNote([c], 'elsewhere');
      const thread = await op.thread([a], since);
      expect({ texts: thread.entries.map((e) => e.text), more: thread.more }).toEqual({
        texts: ['first', 'second'],
        more: false,
      });
    });

    // Half of a large cluster, where nothing folds. A read does not check that a node is known.
    it('the journal and the thread of 1000 scattered nodes', async () => {
      const since = h.now();
      await op.addNote([a], 'Fan noisy');
      await op.addNote([b], 'elsewhere');
      const scattered = Array.from({ length: 999 }, (_, index) => `x${1000 + 2 * index}`);
      const hosts = [...scattered.slice(0, 500), a, ...scattered.slice(500)];
      const page = await op.journal(query(since, { hosts }));
      expect({ texts: page.entries.map((e) => e.text), total: page.total }).toEqual({
        texts: ['Fan noisy'],
        total: 1,
      });
      const thread = await op.thread(hosts, since);
      expect({ texts: thread.entries.map((e) => e.text), more: thread.more }).toEqual({
        texts: ['Fan noisy'],
        more: false,
      });
    });

    it('the reads that search leave the revision where it was', async () => {
      const since = h.now();
      await op.addNote([a], 'Fan noisy');
      const before = await revision();
      await op.journal(query(since, { hosts: [a] }));
      await op.thread([a], since);
      await op.records([a]);
      expect(await revision()).toBe(before);
    });

    it('the thread of no node is empty', async () => {
      const since = h.now();
      await op.addNote([a], 'Fan noisy');
      expect(await op.thread([], since)).toEqual({ entries: [], more: false });
    });

    it('the newest note or logbook entry of each node, each node once', async () => {
      const [rack, rackSpan] = await during(() => op.addNote([b, c], 'Rack recabled'));
      const [psu, psuSpan] = await during(() =>
        op.addLogbookEntry(a, { ...NO_FIELDS, text: 'PSU swapped', part: 'PSU' })
      );
      const [fan, fanSpan] = await during(() => other.addNote([b], 'Fan noisy'));
      const { records } = await op.records([a, b, c]);
      expect(records).toEqual([
        {
          id: fan,
          kind: 'note',
          hosts: b,
          text: 'Fan noisy',
          redacted: null,
          author: 'mlefevre',
          created_at: within(records[0]?.created_at, fanSpan),
        },
        {
          id: psu,
          kind: 'logbook',
          hosts: a,
          text: 'PSU swapped',
          redacted: null,
          author: 'jdoe',
          created_at: within(records[1]?.created_at, psuSpan),
        },
        {
          id: rack,
          kind: 'note',
          hosts: c,
          text: 'Rack recabled',
          redacted: null,
          author: 'jdoe',
          created_at: within(records[2]?.created_at, rackSpan),
        },
      ]);
      // Only the nodes asked for, though the note is on two.
      const asked = await op.records([c]);
      expect(asked.records.map((r) => [r.id, r.hosts])).toEqual([[rack, c]]);
    });

    it('an action and a claim are no record of a node', async () => {
      const note = await op.addNote([a], 'Fan noisy');
      await op.recordAction({ hosts: [a, b], action: 'Power reset', text: 'Hung' });
      await op.claim([a, b], false);
      const { records } = await op.records([a, b]);
      expect(records.map((r) => [r.id, r.hosts])).toEqual([[note, a]]);
    });

    it('a node with no record, or that the store does not know, is in no record', async () => {
      await op.addNote([a], 'Fan noisy');
      expect((await op.records([a, b, h.unknown])).records.map((r) => r.hosts)).toEqual([a]);
      expect(await op.records([b, h.unknown])).toEqual({ records: [] });
    });

    it('the records of no node are none', async () => {
      await op.addNote([a], 'Fan noisy');
      expect(await op.records([])).toEqual({ records: [] });
    });

    it("a board's last updates give each node once, under its newest entry", async () => {
      const first = await op.addNote([a, b, c], 'Rack recabled');
      const second = await op.addNote([b], 'Fan noisy');
      const listed = async (who: StoreOperations) =>
        (await boardOf(who)).last_updates.filter((e) => e.id === first || e.id === second);
      expect((await listed(op)).map((e) => [e.id, e.hosts])).toEqual([
        [second, b],
        [first, fold([a, c])],
      ]);
      expect((await listed(viewer)).map((e) => e.text)).toEqual([null, null]);
    });

    it("a viewer's board has no text, no title and no first-seen time", async () => {
      const now = h.now();
      const key = `${a}|slurm:drain:fan`;
      await op.addNote([a], 'Fan noisy');
      const back = await op.recordAction({
        hosts: [a],
        action: 'End maintenance',
        text: 'Fans back',
        outSince: now - HOUR,
      });
      await op.reportFirstSeen(now, [key]);
      // What the board shows of them: a's last update is the return, the newest.
      const shown = async (who: StoreOperations) => {
        const board = await boardOf(who);
        const ret = board.back.find((e) => e.id === back);
        return { update: updateOf(board, a)?.text, back: [ret?.text, ret?.title] };
      };
      expect(await shown(viewer)).toEqual({ update: null, back: [null, null] });
      expect((await boardOf(viewer)).first_seen).toEqual({});
      expect(await shown(op)).toEqual({ update: 'Fans back', back: ['Fans back', 'Fan noisy'] });
      expect((await boardOf(op)).first_seen[key]).toBe(iso(now));
    });

    it("a viewer's board names BBUI's own actions only", async () => {
      await op.recordAction({ hosts: [a], action: 'IB cable swapped', text: '' });
      await op.recordAction({ hosts: [b], action: 'Power reset', text: '' });
      const names = async (who: StoreOperations) => {
        const board = await boardOf(who);
        return [a, b].map((name) => updateOf(board, name)?.action);
      };
      expect(await names(op)).toEqual(['IB cable swapped', 'Power reset']);
      expect(await names(viewer)).toEqual([null, 'Power reset']);
    });

    it("a viewer's host record has who and when, and no text", async () => {
      const [note, noteSpan] = await during(() => op.addNote([a, b], 'Fan noisy'));
      const [entry, entrySpan] = await during(() =>
        op.addLogbookEntry(a, { text: 'Fan swapped', part: 'Fan', serial: 'SN-42', ticket: 'T-7' })
      );
      const [, claimSpan] = await during(() => op.claim([a], false));
      const record = await viewer.host(a);
      expect(record).toEqual({
        host: a,
        notes: [
          {
            id: note,
            hosts: fold([a, b]),
            text: null,
            redacted: null,
            author: 'jdoe',
            created_at: within(record.notes[0]?.created_at, noteSpan),
          },
        ],
        claim: { user: 'jdoe', since: within(record.claim?.since, claimSpan) },
        logbook: [
          {
            id: entry,
            text: null,
            redacted: null,
            ...NO_FIELDS,
            author: 'jdoe',
            created_at: within(record.logbook[0]?.created_at, entrySpan),
          },
        ],
      });
    });

    it('a viewer is refused the journal, the thread and the records', async () => {
      expect(await refusal(() => viewer.journal(query(h.now())))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.thread([a], h.now()))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.records([a]))).toEqual(TOO_LOW);
    });

    it('a viewer writes nothing', async () => {
      const before = await revision();
      const entry = { text: 'Fan swapped', ...NO_FIELDS };
      const record = { hosts: [a], action: 'Power reset', text: 'Hung' };
      expect(await refusal(() => viewer.addNote([a], 'Fan noisy'))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.addLogbookEntry(a, entry))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.recordAction(record))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.claim([a], false))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.release([a]))).toEqual(TOO_LOW);
      expect(
        await refusal(() => viewer.reportFirstSeen(h.now(), [`${a}|slurm:drain:fan`]))
      ).toEqual(TOO_LOW);
      expect(await revision()).toBe(before);
    });

    it('a viewer is refused before anything else is checked', async () => {
      const blank = { text: ' ', ...NO_FIELDS };
      const nameless = { hosts: [h.unknown], action: ' ', text: '' };
      expect(await refusal(() => viewer.addNote([], ' '))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.addLogbookEntry(h.unknown, blank))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.recordAction(nameless))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.claim([h.unknown], false))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.claim([], false))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.release([]))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.reportFirstSeen(h.now(), ['\0']))).toEqual(TOO_LOW);
    });

    it('a viewer marks their visit', async () => {
      const [at, span] = await during(() => viewer.markRead());
      inSpan(at, span);
      expect((await boardOf(viewer)).me).toEqual({ user: 'akim', last_visit: iso(at) });
    });

    it('an admin removes the text of a note: the note stays, and says who, when and why', async () => {
      const since = h.now();
      const [id, written] = await during(() => op.addNote([a, b], SECRET));
      const [, span] = await during(() => admin.removeText(id, ' It held a password '));
      const [note] = (await op.host(a)).notes;
      const redacted = {
        by: 'alice',
        at: within(note?.redacted?.at, span),
        reason: 'It held a password',
      };
      const left = {
        id,
        hosts: fold([a, b]),
        text: null,
        redacted,
        author: 'jdoe',
        created_at: within(note?.created_at, written),
      };
      expect(note).toEqual(left);
      expect((await op.host(b)).notes[0]).toEqual(left);
      const { entries } = await op.journal(query(since, { chip: 'notes' }));
      expect(entries).toEqual([{ ...left, kind: 'note', action: null, ...NO_FIELDS, plan: null }]);
      expect((await op.thread([a], since)).entries[0]).toEqual(entries[0]);
      expect((await op.records([a, b])).records).toEqual([{ ...left, kind: 'note' }]);
    });

    it('a logbook entry whose text is removed keeps its part, serial and ticket', async () => {
      const fields = { part: 'BMC', serial: 'SN-42', ticket: 'T-7' };
      const [id, written] = await during(() => op.addLogbookEntry(a, { text: SECRET, ...fields }));
      const [, span] = await during(() => admin.removeText(id, 'It held a password'));
      const [entry] = (await op.host(a)).logbook;
      expect(entry).toEqual({
        id,
        text: null,
        redacted: {
          by: 'alice',
          at: within(entry?.redacted?.at, span),
          reason: 'It held a password',
        },
        ...fields,
        author: 'jdoe',
        created_at: within(entry?.created_at, written),
      });
    });

    it('a removal is an entry of its own, and no update of its nodes', async () => {
      const since = h.now();
      const id = await op.addNote([a, b], SECRET);
      const [, span] = await during(() => admin.removeText(id, 'It held a password'));
      const { entries } = await op.journal(query(since, { chip: 'actions' }));
      expect(entries[0]?.id).toMatch(JOURNAL_ID);
      expect(entries).toEqual([
        {
          id: entries[0]?.id,
          kind: 'removal',
          hosts: fold([a, b]),
          action: 'Removed the text of a note by jdoe',
          text: 'It held a password',
          redacted: null,
          ...NO_FIELDS,
          plan: null,
          author: 'alice',
          created_at: within(entries[0]?.created_at, span),
        },
      ]);
      // The newest of the journal, though not of the board.
      expect((await op.journal(query(since))).entries[0]).toEqual(entries[0]);
      expect(updateOf(await boardOf(op), a)).toMatchObject({ id, kind: 'note', text: null });

      const logged = await op.addLogbookEntry(c, { text: SECRET, ...NO_FIELDS });
      await admin.removeText(logged, 'It held a password');
      const [newest] = (await op.journal(query(since))).entries;
      expect(newest?.action).toBe('Removed the text of a logbook entry by jdoe');
    });

    it('the search finds a removed text by the reason of its removal, no more by its words', async () => {
      const since = h.now();
      const id = await op.addNote([a], SECRET);
      await admin.removeText(id, 'Leaked by mistake');
      const found = async (text: string) =>
        (await op.journal(query(since, { text }))).entries.map((e) => e.kind);
      expect(await found('hunter2')).toEqual([]);
      expect(await found('leaked')).toEqual(['removal', 'note']);
    });

    it('a return is titled by the next record that has a text, else by its own', async () => {
      const outSince = h.now() - HOUR;
      const note = await op.addNote([a], 'PSU swapped');
      const logged = await op.addLogbookEntry(a, { text: SECRET, ...NO_FIELDS });
      const back = await op.recordAction({
        hosts: [a],
        action: 'End maintenance',
        text: 'Power is back',
        outSince,
      });
      const title = async () => (await boardOf(op)).back.find((e) => e.id === back)?.title;
      expect(await title()).toBe(SECRET);
      await admin.removeText(logged, 'It held a password');
      expect(await title()).toBe('PSU swapped');
      await admin.removeText(note, 'Wrong node');
      expect(await title()).toBe('Power is back');
    });

    it('a viewer reads who removed a text and when, not why', async () => {
      const note = await op.addNote([a], SECRET);
      const entry = await op.addLogbookEntry(a, { text: SECRET, ...NO_FIELDS });
      const [, span] = await during(async () => {
        await admin.removeText(note, 'It held a password');
        await admin.removeText(entry, 'It held a password');
      });
      const { notes, logbook } = await viewer.host(a);
      for (const read of [notes[0], logbook[0]]) {
        expect(read?.text).toBeNull();
        expect(read?.redacted).toEqual({
          by: 'alice',
          at: within(read?.redacted?.at, span),
          reason: null,
        });
      }
    });

    it('removes nothing for a lower role, an unknown entry, another kind, a bad reason or twice', async () => {
      const since = h.now();
      const note = await op.addNote([a], SECRET);
      const logged = await op.addLogbookEntry(b, { text: SECRET, ...NO_FIELDS });
      const reset = await op.recordAction({ hosts: [c], action: 'Power reset', text: SECRET });
      const gone = await op.addNote([a], SECRET);
      await admin.removeText(gone, 'It held a password');
      const state = async () => ({
        revision: await revision(),
        entries: (await op.journal(query(since))).entries,
      });
      const before = await state();
      const why = 'It held a password';
      const forbidden = (user: string, role: string) =>
        refused('forbidden')(`admin level needed, ${user} is ${role}`);
      const none = (id: string) => unknown(`There is no entry ${id}.`);
      const cases: [StoreOperations, string, string, ReturnType<typeof invalid>][] = [
        [op, note, why, forbidden('jdoe', 'operator')],
        [viewer, note, why, forbidden('akim', 'viewer')],
        // Before anything else is checked.
        [op, 'n-999999', ' ', forbidden('jdoe', 'operator')],
        ...['n-999999', 'x', 'n-99999999999999999999', logged.replace('l-', 'n-')].map(
          (id): (typeof cases)[number] => [admin, id, why, none(id)]
        ),
        [admin, reset, why, invalid('Only a note or a logbook entry can have its text removed.')],
        [admin, note, '  ', invalid('A reason is required.')],
        [admin, note, 'a\nb', invalid('One line only: the reason holds a line break.')],
        [admin, gone, why, conflict('Already removed by alice')],
      ];
      for (const [who, id, reason, expected] of cases) {
        expect(await refusal(() => who.removeText(id, reason)), id).toEqual(expected);
        expect(await state(), id).toEqual(before);
      }
    });

    it('an unknown node has no record', async () => {
      expect(await refusal(() => op.host(h.unknown))).toEqual(
        unknown(`${h.unknown} is not in the inventory`)
      );
    });
  });
}

/** Registers the suite of the plans under `name`, as `storeContract` does. */
export function planContract(name: string, harness: () => Awaitable<PlanHarness>): void {
  describe(name, () => {
    let h: PlanHarness;
    let a: string;
    let b: string;
    let op: StoreOperations & PlanOperations;
    let other: StoreOperations & PlanOperations;
    let viewer: StoreOperations & PlanOperations;

    beforeEach(async () => {
      h = await harness();
      [a, b] = h.free;
      op = h.as(JDOE);
      other = h.as(MLEFEVRE);
      viewer = h.as(AKIM);
    });

    const boardOf = (who: StoreOperations) => readBoard(h, who);
    const revision = async () => (await boardOf(op)).revision;
    const during = <T>(write: () => Awaitable<T>) => timed(h, write);

    it('plans a maintenance, scheduled, with its created entry', async () => {
      const now = h.now();
      const [id, span] = await during(() => op.plan(pduSwap(now, [a, b])));
      expect(id).toMatch(/^p-\d+$/);
      const plan = (await boardOf(op)).plans.find((p) => p.id === id);
      expect(plan).toEqual({
        id,
        kind: 'maintenance',
        hosts: fold([a, b]),
        reason: 'PDU swap',
        drain_at: iso(now + HOUR),
        starts_at: iso(now + HOUR),
        ends_at: iso(now + 2 * HOUR),
        assignee: 'jdoe',
        author: 'jdoe',
        created_at: within(plan?.created_at, span),
        state: 'scheduled',
        held: null,
        drained: null,
        maintained: null,
        failed: null,
      });
      const { entries } = await op.journal(query(span.from, { plan: id }));
      expect(entries[0]?.id).toMatch(JOURNAL_ID);
      expect(entries).toEqual([
        {
          id: entries[0]?.id,
          kind: 'plan',
          hosts: fold([a, b]),
          action: 'created',
          text: 'PDU swap',
          redacted: null,
          ...NO_FIELDS,
          plan: id,
          author: 'jdoe',
          created_at: within(entries[0]?.created_at, span),
        },
      ]);
    });

    it('refuses the nodes, the window, who intervenes and the reason the checks refuse', async () => {
      const now = h.now();
      const input = pduSwap(now, [a, b]);
      const refusedWith = (change: Partial<PlanInput>) =>
        refusal(() => op.plan({ ...input, ...change }));
      expect(await refusedWith({ hosts: [] })).toEqual(invalid('A plan needs a node.'));
      expect(await refusedWith({ hosts: [a, h.unknown] })).toEqual(
        unknown(`${h.unknown} is not in the inventory`)
      );
      expect(await refusedWith({ drainAt: now + MINUTE, startsAt: now + MINUTE })).toEqual(
        invalid('Start at least 5 minutes from now.')
      );
      expect(await refusedWith({ endsAt: input.startsAt })).toEqual(
        invalid('End after the start.')
      );
      expect(await refusedWith({ assignee: 'j doe' })).toEqual(
        invalid('Who intervenes is a user name: letters, digits, . _ or -.')
      );
      expect(await refusedWith({ reason: '-f' })).toEqual(
        invalid('A reason cannot start with "-".')
      );
    });

    it('refuses a Drain only plan with no Slurm node', async () => {
      const input = { ...pduSwap(h.now(), [h.notSlurm]), kind: 'drain' as const };
      expect(await refusal(() => op.plan(input))).toEqual(invalid('None of them is a Slurm node.'));
    });

    it('refuses a node another plan holds then, naming it and its window in UTC', async () => {
      const input = pduSwap(h.now(), [a, b]);
      // Its window starts at its drain, 10 minutes before its start.
      const first = { ...input, drainAt: input.startsAt - 10 * MINUTE };
      await op.plan(first);
      expect(await refusal(() => other.plan({ ...input, reason: 'Other' }))).toEqual(
        conflict(`${a} is in "PDU swap" ${utcWindow(first.drainAt, first.endsAt)}.`)
      );
    });

    it('cancels a scheduled plan, once', async () => {
      const since = h.now();
      const id = await op.plan(pduSwap(since, [a, b]));
      const [, span] = await during(() => op.cancelPlan(id, 'Postponed'));
      expect((await boardOf(op)).plans.find((p) => p.id === id)?.state).toBe('cancelled');
      const { entries } = await op.journal(query(since, { plan: id }));
      expect(entries.map((e) => e.action)).toEqual(['cancelled', 'created']);
      expect(entries[0]?.id).toMatch(JOURNAL_ID);
      expect(entries[0]).toEqual({
        id: entries[0]?.id,
        kind: 'plan',
        hosts: fold([a, b]),
        action: 'cancelled',
        text: 'Postponed',
        redacted: null,
        ...NO_FIELDS,
        plan: id,
        author: 'jdoe',
        created_at: within(entries[0]?.created_at, span),
      });
      expect(await refusal(() => op.cancelPlan(id, 'Postponed'))).toEqual(
        conflict(`Plan ${id} is cancelled: only a scheduled or waiting plan can be cancelled.`)
      );
    });

    it('End now takes a running plan only, and a change needs a known plan and a reason', async () => {
      const id = await op.plan(pduSwap(h.now(), [a, b]));
      expect(await refusal(() => op.endPlan(id, 'Done early'))).toEqual(
        conflict(`Plan ${id} is scheduled: only a running plan can be ended.`)
      );
      expect(await refusal(() => op.cancelPlan(id, '  '))).toEqual(
        invalid('A reason is required.')
      );
      expect(await refusal(() => op.cancelPlan('p-999999', 'Postponed'))).toEqual(
        unknown('There is no plan p-999999.')
      );
      expect(await refusal(() => op.endPlan('p-999999', 'Done early'))).toEqual(
        unknown('There is no plan p-999999.')
      );
      expect(await refusal(() => op.startPlan('p-999999'))).toEqual(
        unknown('There is no plan p-999999.')
      );
    });

    it('a plan that was missed waits, and Start now runs it from now to the same end', async () => {
      const since = h.now();
      const id = await op.plan(pduSwap(since, [a, b]));
      const planNow = async () => (await boardOf(op)).plans.find((p) => p.id === id);
      const refusedStart = (state: string) =>
        conflict(`Plan ${id} is ${state}: only a waiting plan can be started.`);
      expect(await refusal(() => other.startPlan(id))).toEqual(refusedStart('scheduled'));
      const before = await planNow();
      await h.miss(id);
      expect(await planNow()).toEqual({ ...before, state: 'waiting' });
      const missed = await op.journal(query(since, { plan: id, by: 'bbui' }));
      expect(missed.entries.map((e) => [e.kind, e.action, e.hosts])).toEqual([
        ['plan', 'not started', fold([a, b])],
      ]);
      const due = before!.drain_at.slice(0, 16).replace('T', ' ');
      expect(missed.entries[0]?.text).toContain(`Not started: due at ${due} UTC`);
      // It holds its nodes until then.
      const soon = h.now() + 10 * MINUTE;
      const again = { ...pduSwap(since, [a]), drainAt: soon, startsAt: soon };
      expect(await refusal(() => op.plan(again))).toMatchObject({ kind: 'conflict' });
      expect(await refusal(() => op.endPlan(id, 'Done early'))).toEqual(
        conflict(`Plan ${id} is waiting: only a running plan can be ended.`)
      );

      const [, span] = await during(() => other.startPlan(id));
      const started = await planNow();
      expect(started).toEqual({
        ...before,
        drain_at: within(started?.drain_at, span),
        starts_at: started?.drain_at,
      });
      const { entries } = await op.journal(query(since, { plan: id, by: 'mlefevre' }));
      expect(entries).toEqual([
        {
          id: entries[0]?.id,
          kind: 'plan',
          hosts: fold([a, b]),
          action: 'start now',
          text: '',
          redacted: null,
          ...NO_FIELDS,
          plan: id,
          author: 'mlefevre',
          created_at: within(entries[0]?.created_at, span),
        },
      ]);
      expect(await refusal(() => op.startPlan(id))).toEqual(refusedStart('scheduled'));
    });

    it('cancels a plan that was missed', async () => {
      const id = await op.plan(pduSwap(h.now(), [a, b]));
      await h.miss(id);
      await op.cancelPlan(id, 'Postponed');
      expect((await boardOf(op)).plans.find((p) => p.id === id)?.state).toBe('cancelled');
    });

    it('a plan made and a plan cancelled move the revision', async () => {
      let plan = '';
      const stuck = await unmoved(revision, [
        [
          'plan',
          async () => {
            plan = await op.plan(pduSwap(h.now(), [a, b]));
          },
        ],
        ['cancel', () => op.cancelPlan(plan, 'Postponed')],
      ]);
      expect(stuck).toEqual([]);
    });

    it("a viewer's board has a plan without its reason", async () => {
      const id = await op.plan(pduSwap(h.now(), [a, b]));
      // a's last update is the plan's created entry.
      const shown = async (who: StoreOperations) => {
        const board = await boardOf(who);
        const plan = board.plans.find((p) => p.id === id);
        return {
          update: updateOf(board, a)?.text,
          reason: plan?.reason,
          assignee: plan?.assignee,
        };
      };
      expect(await shown(viewer)).toEqual({ update: null, reason: null, assignee: 'jdoe' });
      expect(await shown(op)).toEqual({
        update: 'PDU swap',
        reason: 'PDU swap',
        assignee: 'jdoe',
      });
    });

    it('a viewer writes nothing', async () => {
      const input = pduSwap(h.now(), [a, b]);
      const id = await op.plan(input);
      const before = await revision();
      expect(await refusal(() => viewer.plan({ ...input, hosts: [h.notSlurm] }))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.cancelPlan(id, 'Postponed'))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.endPlan(id, 'Done early'))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.startPlan(id))).toEqual(TOO_LOW);
      expect(await revision()).toBe(before);
      // Before anything else is checked.
      expect(await refusal(() => viewer.plan({ ...input, hosts: [] }))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.cancelPlan('p-999999', ' '))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.endPlan('p-999999', ' '))).toEqual(TOO_LOW);
      expect(await refusal(() => viewer.startPlan('p-999999'))).toEqual(TOO_LOW);
    });
  });
}

/** Registers the suite of the silence links under `name`, as `storeContract` does. */
export function silenceLinkContract(
  name: string,
  harness: () => Awaitable<SilenceLinkHarness>
): void {
  describe(name, () => {
    let h: SilenceLinkHarness;
    let a: string;
    let op: StoreOperations & SilenceLinkOperations;

    beforeEach(async () => {
      h = await harness();
      [a] = h.free;
      op = h.as(JDOE);
    });

    const revision = async () => (await readBoard(h, op)).revision;

    it('links a silence without moving the revision, and refuses no node, an unknown node or silence', async () => {
      const silence = await h.silence([a]);
      const before = await revision();
      await op.linkSilence(silence, [a]);
      expect(await revision()).toBe(before);
      expect(await refusal(() => op.linkSilence(silence, []))).toEqual(
        invalid('A silence link needs a node.')
      );
      expect(await refusal(() => op.linkSilence(silence, [h.unknown]))).toEqual(
        unknown(`${h.unknown} is not in the inventory`)
      );
      expect(await refusal(() => op.linkSilence('no-such-silence', [a]))).toEqual(
        unknown('No silence has the id no-such-silence')
      );
    });

    it('a viewer links nothing', async () => {
      const viewer = h.as(AKIM);
      const silence = await h.silence([a]);
      expect(await refusal(() => viewer.linkSilence(silence, [a]))).toEqual(TOO_LOW);
      // Before anything else is checked.
      expect(await refusal(() => viewer.linkSilence('no-such-silence', []))).toEqual(TOO_LOW);
    });
  });
}
