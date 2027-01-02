import { STARTS } from '../../src/data/journalKinds';
import { expand, fold } from '../../src/data/nodeset';
import type { News } from '../../src/store/board';
import type { StoreClaim } from '../../src/store/claims';
import { ENTRY_ID, ENTRY_PREFIX, type StoreEntry } from '../../src/store/entries';
import { PLAN_ID, PLAN_PREFIX, type StorePlan } from '../../src/store/plans';
import { Outage, type Database, type Row, type Statements, type Value } from './database';

/**
 * The rows of one statement. SQLite takes 32,766 parameters, but its driver looks for each by name,
 * among them all, and the whole server waits: the threads of 20,000 hosts take 1.4 s in one query,
 * 0.12 s in parts of 1000.
 */
const MAX_ROWS = 1000;

/**
 * The hosts of a plan in one statement: each takes several parameters, and the driver's time grows
 * faster than their number. 30,000 hosts are saved in 0.5 s, against 1 s with 125.
 */
const MAX_PLAN_HOSTS = 25;

const CLAIM_PREFIX = 'c-';

const ENTRY_COLUMNS =
  'kind, hosts, action, text, part, serial, ticket, out_since, batches, author, created_at, plan_id';
const READ_COLUMNS = `id, ${ENTRY_COLUMNS}, redacted_by, redacted_at, redacted_reason`;

/** What a page reports of an issue, ms: when it was first seen, and when it was last sent. */
export type FirstSeen = Map<string, { at: number; lastSent: number }>;

/** The server that does the store's own work, null for none, and its last heartbeat, ms. */
export type WorkerRow = { holder: string | null; heartbeatAt: number | null };

/** A time without a worker, ms. */
export type Gap = { from: number; to: number };

/** The step under way: written before the packs are called, closed once they have answered. */
export type StepName = 'drain' | 'start' | 'probe' | 'stop' | 'resume';

/** A plan with the worker's own state. Its lists of hosts all come in the plan's order. */
export type PlanRow = StorePlan & {
  /**
   * When the packs first answered its return, or when it was cancelled; null before. Kept once the plan
   * is over: its last entry says how late its end began.
   */
  returningAt: number | null;
  /** When its drain step closed, null before: a start is late from there, or from its own time. */
  drainEnded: number | null;
  /**
   * When another plan that shares a node was last over, with nothing left to give back, null before:
   * its drain or its start waited for that. `freePlans` alone writes it.
   */
  freedAt: number | null;
  step: { name: StepName; at: number } | null;
  /**
   * When its last Slurm job ended, on the pack's clock, or BBUI's own time when the job left no
   * result; null before one. Older data says nothing of its nodes.
   */
  slurmUntil: number | null;
  /** By host. A host with neither a job nor a note is not in it. */
  work: Map<string, HostWork>;
};

/**
 * `job`: the pack's job of the host, kept until the host is decided: a probe's is compared with the
 * last pass after the job has ended. `note`: why the host failed or was left, kept until an entry
 * says it: for a return, the plan's last one.
 */
export type HostWork = { job: string | null; note: string | null };

/** The rows as the store's rules read them. The entries come newest first. */
export type Reads = {
  /** Goes up by one with each write that changes something. */
  revision(): Promise<number>;
  /** The user's last "Mark as seen", ms, or null. */
  lastVisit(user: string): Promise<number | null>;
  /** The entries written at `from` or later, and before `to`. */
  entriesSince(from: number, to?: number): Promise<StoreEntry[]>;
  /** `newsOf` all the entries, counted without reading them. */
  newsSince(from: number, user: string): Promise<News>;
  /** The entries written at `from` or later on one of the hosts, a node set at most. */
  entriesOn(hosts: readonly string[], from?: number): Promise<StoreEntry[]>;
  /** The entry with this id, undefined when there is none. */
  entry(id: string): Promise<StoreEntry | undefined>;
  /** Whether an entry has had its text removed. */
  hasRemovedText(): Promise<boolean>;
  claims(): Promise<StoreClaim[]>;
  firstSeen(): Promise<FirstSeen>;
  worker(): Promise<WorkerRow>;
  /** When Slurm's pack last answered, ms, or up to an hour before; null when it never has. */
  slurmSeen(): Promise<number | null>;
  /** The gaps that end at `at` or later, oldest first. */
  gapsSince(at: number): Promise<Gap[]>;
  /**
   * The plans, oldest first. `live`: scheduled, waiting, running, or returning. With `since`, those
   * too whose planned end, cancel or return is at that time or later.
   */
  plans(filter: 'live' | { since: number }): Promise<PlanRow[]>;
  /** The plan with this id, undefined when there is none. */
  plan(id: string): Promise<PlanRow | undefined>;
  /** What tells whether the plan was cancelled meanwhile, without reading its hosts. */
  planState(id: string): Promise<Pick<PlanRow, 'state' | 'returning' | 'step'> | undefined>;
  /** The id for the next plan: free for as long as the write that reads it lasts. */
  nextPlanId(): Promise<string>;
};

/** The writes: `Repository.write` alone gives them. */
export type Writes = {
  moveRevision(): Promise<void>;
  /** Marks the board as read by the user at this time. */
  setLastVisit(user: string, at: number): Promise<void>;
  addEntry(entry: Omit<StoreEntry, 'id'>): Promise<StoreEntry>;
  /** Empties the text of an entry there is, and keeps who removed it, when and why. */
  removeText(id: string, removed: NonNullable<StoreEntry['removed']>): Promise<void>;
  addClaim(claim: Omit<StoreClaim, 'id'>): Promise<StoreClaim>;
  /** Takes the hosts out of their claims, and deletes the claims of `ended`, which hold no other. */
  leaveClaims(hosts: readonly string[], ended: readonly StoreClaim[]): Promise<void>;
  /** Adds the keys, first seen at `at`. A key already there keeps its time, and was sent `now`. */
  sendFirstSeen(keys: readonly string[], at: number, now: number): Promise<void>;
  dropFirstSeen(keys: readonly string[]): Promise<void>;
  setWorker(holder: string | null, heartbeatAt: number | null): Promise<void>;
  setSlurmSeen(at: number): Promise<void>;
  addGap(gap: Gap): Promise<void>;
  /**
   * Adds a plan under its own id, from `nextPlanId` in the same write. Throws for one that has
   * changed a host already.
   */
  addPlan(plan: StorePlan): Promise<void>;
  /**
   * Writes the times, the state, the cancel and the steps as this row has them, and what became of
   * its hosts: read the row in the same write, or a cancel made meanwhile is lost. Who made the
   * plan, why and on which hosts never changes. Throws when there is no such plan, or for a host
   * that it does not have.
   */
  savePlan(plan: PlanRow): Promise<void>;
  /**
   * Sets `freedAt` on the other live plans that share a node with this one: in the write that ends
   * its return, or that ends it with nothing to give back.
   */
  freePlans(id: string, at: number): Promise<void>;
  /**
   * Sets the job and the note of these hosts alone, null for none, without reading the plan. Throws
   * for a host that it does not have.
   */
  setWork(id: string, work: ReadonlyMap<string, HostWork>): Promise<void>;
};

export type Repository = Reads & {
  /** Rejects when the database does not answer. */
  check(): Promise<void>;
  /** `Database.write`, on the rows: `work` awaits nothing but them. */
  write<T>(work: (rows: Reads & Writes) => Promise<T>): Promise<T>;
  /** `Database.forgetOverwritten`: after a removal, once it is committed. */
  forgetOverwritten(): Promise<void>;
};

/** `$2, $3, $4` for 3 values from the second one on. */
const places = (values: readonly unknown[], first = 1) =>
  values.map((_, index) => `$${index + first}`).join(', ');

/** Runs `statement` on the values, each once, in parts of `size`. */
async function inParts<V>(
  values: readonly V[],
  statement: (part: V[]) => Promise<unknown>,
  size = MAX_ROWS
): Promise<void> {
  const once = [...new Set(values)];
  for (let from = 0; from < once.length; from += size) {
    await statement(once.slice(from, from + size));
  }
}

type EntryRow = Pick<StoreEntry, 'kind' | 'action' | 'text' | 'part' | 'serial' | 'ticket'> & {
  id: number;
  hosts: string;
  out_since: number | null;
  batches: number | null;
  author: string;
  created_at: number;
  redacted_by: string | null;
  redacted_at: number;
  redacted_reason: string;
  plan_id: number | null;
};

function toEntry(row: Row): StoreEntry {
  // Field by field: a rest pattern takes twice the time, on the 20,000 rows of a journal.
  const e = row as EntryRow;
  const entry: StoreEntry = {
    id: `${ENTRY_PREFIX[e.kind]}-${e.id}`,
    kind: e.kind,
    hosts: e.hosts === '' ? [] : expand(e.hosts),
    action: e.action,
    text: e.text,
    part: e.part,
    serial: e.serial,
    ticket: e.ticket,
    by: e.author,
    at: e.created_at,
    outSince: e.out_since,
  };
  if (e.batches !== null) entry.batches = e.batches;
  if (e.plan_id !== null) entry.plan = `${PLAN_PREFIX}${e.plan_id}`;
  if (e.redacted_by !== null) {
    entry.removed = { by: e.redacted_by, at: e.redacted_at, reason: e.redacted_reason };
  }
  return entry;
}

type PlanFields = {
  id: number;
  kind: StorePlan['kind'];
  reason: string;
  assignee: string;
  author: string;
  created_at: number;
  drain_at: number;
  starts_at: number;
  ends_at: number;
  state: StorePlan['state'];
  cancelled_at: number | null;
  drain_ran: number;
  drain_ended_at: number | null;
  freed_at: number | null;
  is_returning: number;
  returning_at: number | null;
  step: StepName | null;
  step_at: number;
  slurm_until: number | null;
};

/** The lists of a plan that name some of its hosts, each a column of 0 and 1. */
const HOST_LISTS = ['drained', 'maintained', 'failed', 'held'] as const;
type HostList = (typeof HOST_LISTS)[number];

/** What changes of a plan's host. */
type HostState = Record<HostList, number> & HostWork;
type HostRow = HostState & { position: number; host: string };

const HOST_STATE = [...HOST_LISTS, 'job', 'note'] as const;
const HOST_COLUMNS = ['position', 'host', ...HOST_STATE] as const;

/** `isLivePlan`, and a plan that returns: a cancelled one is no longer live. */
const LIVE = "(state IN ('scheduled', 'waiting', 'running') OR is_returning = 1)";

const planNumber = (id: string) => Number(id.slice(PLAN_PREFIX.length));

const toStep = ({ step, step_at }: Pick<PlanFields, 'step' | 'step_at'>): PlanRow['step'] =>
  step === null ? null : { name: step, at: step_at };

function toPlan(p: PlanFields): PlanRow {
  return {
    id: `${PLAN_PREFIX}${p.id}`,
    kind: p.kind,
    hosts: [],
    reason: p.reason,
    drainAt: p.drain_at,
    startsAt: p.starts_at,
    endsAt: p.ends_at,
    assignee: p.assignee,
    by: p.author,
    createdAt: p.created_at,
    state: p.state,
    held: [],
    cancelledAt: p.cancelled_at,
    returning: p.is_returning === 1,
    drainRan: p.drain_ran === 1,
    drained: [],
    maintained: [],
    failed: [],
    returningAt: p.returning_at,
    drainEnded: p.drain_ended_at,
    freedAt: p.freed_at,
    step: toStep(p),
    slurmUntil: p.slurm_until,
    work: new Map(),
  };
}

/** Throws for the first of `named` that is not one of the plan's hosts. */
function needHosts(id: string, named: Iterable<string>, hosts: ReadonlySet<string>): void {
  for (const host of named) {
    if (!hosts.has(host)) throw new Error(`plan ${id} does not have ${host}`);
  }
}

function reads(query: Statements['query']): Reads {
  /**
   * The plans that `where` keeps. In one statement: a write may come between two. CROSS JOIN: SQLite
   * then reads the plans first, and the hosts of those alone. There are far more of the others.
   */
  async function plansWhere(where: string, params: Value[] = []): Promise<PlanRow[]> {
    const rows = await query(
      `SELECT plans.*, ${HOST_COLUMNS.join(', ')} FROM plans CROSS JOIN plan_hosts
       WHERE plan_id = id AND ${where} ORDER BY id, position`,
      params
    );
    const plans = new Map<number, PlanRow>();
    for (const row of rows) {
      const fields = row as PlanFields & HostRow;
      let plan = plans.get(fields.id);
      if (!plan) plans.set(fields.id, (plan = toPlan(fields)));
      const { host, job, note } = fields;
      plan.hosts.push(host);
      for (const list of HOST_LISTS) {
        if (fields[list] === 1) plan[list].push(host);
      }
      if (job !== null || note !== null) plan.work.set(host, { job, note });
    }
    return [...plans.values()];
  }

  return {
    async revision() {
      const [row] = await query('SELECT value FROM revision');
      return row!.value as number;
    },
    async lastVisit(user) {
      const [row] = await query('SELECT last_visit FROM users WHERE name = $1', [user]);
      return (row?.last_visit ?? null) as number | null;
    },
    async entriesSince(from, to = Number.MAX_SAFE_INTEGER) {
      const rows = await query(
        `SELECT ${READ_COLUMNS} FROM entries
         WHERE created_at >= $1 AND created_at < $2
         ORDER BY created_at DESC, id DESC`,
        [from, to]
      );
      return rows.map(toEntry);
    },
    async newsSince(from, user) {
      const [row] = await query(
        `SELECT COUNT(*) FILTER (WHERE kind = 'note') AS notes,
           COUNT(*) FILTER (WHERE action IN (${places(STARTS, 3)})) AS maintenances
         FROM entries WHERE created_at > $1 AND author <> $2`,
        [from, user, ...STARTS]
      );
      return { notes: row!.notes as number, maintenances: row!.maintenances as number };
    },
    async entriesOn(hosts, from = Number.MIN_SAFE_INTEGER) {
      // No row holds a null character, and PostgreSQL refuses a value with one.
      const askable = hosts.filter((host) => !host.includes('\0'));
      // Several parts may find an entry. One copy stays, the one read last: its text may have been
      // removed since the first.
      const rows = new Map<number, Row>();
      await inParts(askable, async (part) => {
        // MATERIALIZED: without it, PostgreSQL may look for the 1000 hosts again for each entry,
        // which takes seconds, with its statistics up to date or not.
        const found = await query(
          `WITH found AS MATERIALIZED (
             SELECT DISTINCT entry_id FROM entry_hosts WHERE host IN (${places(part, 2)})
           )
           SELECT ${READ_COLUMNS} FROM entries
           WHERE created_at >= $1 AND id IN (SELECT entry_id FROM found)`,
          [from, ...part]
        );
        for (const row of found) rows.set(row.id as number, row);
      });
      return [...rows]
        .sort(
          ([idA, a], [idB, b]) => (b.created_at as number) - (a.created_at as number) || idB - idA
        )
        .map(([, row]) => toEntry(row));
    },
    async entry(id) {
      const number = ENTRY_ID.exec(id)?.[1];
      if (number === undefined) return undefined;
      const [row] = await query(`SELECT ${READ_COLUMNS} FROM entries WHERE id = $1`, [
        Number(number),
      ]);
      const entry = row && toEntry(row);
      // Its number alone is the key: the id asked may have another kind's letter.
      return entry?.id === id ? entry : undefined;
    },
    async hasRemovedText() {
      const rows = await query('SELECT id FROM entries WHERE redacted_by IS NOT NULL LIMIT 1');
      return rows.length > 0;
    },
    async claims() {
      const rows = await query(
        `SELECT id, author, since, host FROM claims JOIN claim_hosts ON claim_id = id
         ORDER BY id, host`
      );
      const claims = new Map<Value, StoreClaim>();
      for (const row of rows) {
        const { id, author, since, host } = row as {
          id: number;
          author: string;
          since: number;
          host: string;
        };
        const claim = claims.get(id);
        if (claim) claim.hosts.push(host);
        else claims.set(id, { id: `${CLAIM_PREFIX}${id}`, hosts: [host], by: author, since });
      }
      return [...claims.values()];
    },
    async firstSeen() {
      const rows = await query('SELECT key, at, last_sent_at FROM first_seen');
      return new Map(
        rows.map((row) => [
          row.key as string,
          { at: row.at as number, lastSent: row.last_sent_at as number },
        ])
      );
    },
    async worker() {
      const [row] = await query('SELECT holder, heartbeat_at FROM worker');
      return {
        holder: row!.holder as string | null,
        heartbeatAt: row!.heartbeat_at as number | null,
      };
    },
    async slurmSeen() {
      const [row] = await query('SELECT slurm_seen_at FROM worker');
      return row!.slurm_seen_at as number | null;
    },
    async gapsSince(at) {
      const rows = await query(
        'SELECT started_at, ended_at FROM gaps WHERE ended_at >= $1 ORDER BY id',
        [at]
      );
      return rows.map((row) => ({ from: row.started_at as number, to: row.ended_at as number }));
    },
    plans: (filter) =>
      filter === 'live'
        ? plansWhere(LIVE)
        : plansWhere(`(${LIVE} OR COALESCE(cancelled_at, ends_at) >= $1 OR returning_at >= $1)`, [
            filter.since,
          ]),
    async plan(id) {
      if (!PLAN_ID.test(id)) return undefined;
      const [plan] = await plansWhere('id = $1', [planNumber(id)]);
      return plan;
    },
    async planState(id) {
      if (!PLAN_ID.test(id)) return undefined;
      const [row] = await query(
        'SELECT state, is_returning, step, step_at FROM plans WHERE id = $1',
        [planNumber(id)]
      );
      if (!row) return undefined;
      const fields = row as Pick<PlanFields, 'state' | 'is_returning' | 'step' | 'step_at'>;
      return {
        state: fields.state,
        returning: fields.is_returning === 1,
        step: toStep(fields),
      };
    },
    async nextPlanId() {
      // No plan is ever deleted, and the writes run one at a time: the highest plus one is free.
      const [row] = await query('SELECT MAX(id) AS last FROM plans');
      return `${PLAN_PREFIX}${((row!.last as number | null) ?? 0) + 1}`;
    },
  };
}

function writes(query: Statements['query']): Writes {
  return {
    async moveRevision() {
      await query('UPDATE revision SET value = value + 1');
    },
    async setLastVisit(user, at) {
      await query(
        `INSERT INTO users (name, last_visit) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET last_visit = excluded.last_visit`,
        [user, at]
      );
    },
    async addEntry(entry) {
      const values = [
        entry.kind,
        fold(entry.hosts),
        entry.action,
        entry.text,
        entry.part,
        entry.serial,
        entry.ticket,
        entry.outSince ?? null,
        entry.batches ?? null,
        entry.by,
        entry.at,
        entry.plan === undefined ? null : planNumber(entry.plan),
      ];
      const [row] = await query(
        `INSERT INTO entries (${ENTRY_COLUMNS}) VALUES (${places(values)}) RETURNING id`,
        values
      );
      const id = row!.id!;
      await inParts(entry.hosts, (hosts) =>
        query(
          `INSERT INTO entry_hosts (entry_id, host)
           VALUES ${hosts.map((_, index) => `($1, $${index + 2})`).join(', ')}`,
          [id, ...hosts]
        )
      );
      return { ...entry, id: `${ENTRY_PREFIX[entry.kind]}-${id}` };
    },
    async removeText(id, { by, at, reason }) {
      await query(
        `UPDATE entries SET text = '', redacted_by = $1, redacted_at = $2, redacted_reason = $3
         WHERE id = $4`,
        [by, at, reason, Number(ENTRY_ID.exec(id)![1])]
      );
    },
    async addClaim(claim) {
      const [row] = await query('INSERT INTO claims (author, since) VALUES ($1, $2) RETURNING id', [
        claim.by,
        claim.since,
      ]);
      const id = row!.id!;
      await inParts(claim.hosts, (hosts) =>
        query(
          `INSERT INTO claim_hosts (claim_id, host)
           VALUES ${hosts.map((_, index) => `($1, $${index + 2})`).join(', ')}`,
          [id, ...hosts]
        )
      );
      return { ...claim, id: `${CLAIM_PREFIX}${id}` };
    },
    async leaveClaims(hosts, ended) {
      await inParts(hosts, (part) =>
        query(`DELETE FROM claim_hosts WHERE host IN (${places(part)})`, part)
      );
      const ids = ended.map(({ id }) => Number(id.slice(CLAIM_PREFIX.length)));
      await inParts(ids, (part) => query(`DELETE FROM claims WHERE id IN (${places(part)})`, part));
    },
    async sendFirstSeen(keys, at, now) {
      await inParts(keys, (part) =>
        query(
          `INSERT INTO first_seen (at, last_sent_at, key)
           VALUES ${part.map((_, index) => `($1, $2, $${index + 3})`).join(', ')}
           ON CONFLICT (key) DO UPDATE SET last_sent_at = excluded.last_sent_at`,
          [at, now, ...part]
        )
      );
    },
    async dropFirstSeen(keys) {
      await inParts(keys, (part) =>
        query(`DELETE FROM first_seen WHERE key IN (${places(part)})`, part)
      );
    },
    async setWorker(holder, heartbeatAt) {
      await query('UPDATE worker SET holder = $1, heartbeat_at = $2', [holder, heartbeatAt]);
    },
    async setSlurmSeen(at) {
      await query('UPDATE worker SET slurm_seen_at = $1', [at]);
    },
    async addGap({ from, to }) {
      await query('INSERT INTO gaps (started_at, ended_at) VALUES ($1, $2)', [from, to]);
    },
    async addPlan(plan) {
      const [done] = HOST_LISTS.flatMap((list) => plan[list]);
      if (done !== undefined) {
        throw new Error(`the new plan ${plan.id} has already changed ${done}`);
      }
      const id = planNumber(plan.id);
      const values = [
        id,
        plan.kind,
        plan.reason,
        plan.assignee,
        plan.by,
        plan.createdAt,
        plan.drainAt,
        plan.startsAt,
        plan.endsAt,
        plan.state,
        plan.cancelledAt,
        Number(plan.drainRan),
        Number(plan.returning),
      ];
      await query(
        `INSERT INTO plans (id, kind, reason, assignee, author, created_at, drain_at, starts_at,
           ends_at, state, cancelled_at, drain_ran, is_returning)
         VALUES (${places(values)})`,
        values
      );
      const hosts = plan.hosts.map((host, position) => ({ host, position }));
      await inParts(
        hosts,
        (part) =>
          query(
            `INSERT INTO plan_hosts (plan_id, position, host, ${HOST_LISTS.join(', ')})
             VALUES ${part.map((_, i) => `($1, $${2 * i + 2}, $${2 * i + 3}, 0, 0, 0, 0)`).join(', ')}`,
            [id, ...part.flatMap(({ host, position }) => [position, host])]
          ),
        MAX_PLAN_HOSTS
      );
    },
    async savePlan(plan) {
      const id = planNumber(plan.id);
      const found = await query(
        `UPDATE plans SET drain_at = $1, starts_at = $2, ends_at = $3, state = $4,
           cancelled_at = $5, drain_ran = $6, drain_ended_at = $7, is_returning = $8,
           returning_at = $9, step = $10, step_at = $11, slurm_until = $12
         WHERE id = $13 RETURNING id`,
        [
          plan.drainAt,
          plan.startsAt,
          plan.endsAt,
          plan.state,
          plan.cancelledAt,
          Number(plan.drainRan),
          plan.drainEnded,
          Number(plan.returning),
          plan.returningAt,
          plan.step?.name ?? null,
          plan.step?.at ?? null,
          plan.slurmUntil,
          id,
        ]
      );
      if (found.length === 0) throw new Error(`there is no plan ${plan.id}`);
      // The hosts that changed alone: a step on thousands of them saves the plan many times.
      const kept = (await query(
        `SELECT ${HOST_COLUMNS.join(', ')} FROM plan_hosts WHERE plan_id = $1`,
        [id]
      )) as HostRow[];
      const hosts = new Set(kept.map(({ host }) => host));
      for (const list of HOST_LISTS) needHosts(plan.id, plan[list], hosts);
      needHosts(plan.id, plan.work.keys(), hosts);
      const drained = new Set(plan.drained);
      const maintained = new Set(plan.maintained);
      const failed = new Set(plan.failed);
      const held = new Set(plan.held);
      const changed = kept.flatMap((row) => {
        const { host } = row;
        const state: HostState = {
          drained: Number(drained.has(host)),
          maintained: Number(maintained.has(host)),
          failed: Number(failed.has(host)),
          held: Number(held.has(host)),
          job: plan.work.get(host)?.job ?? null,
          note: plan.work.get(host)?.note ?? null,
        };
        const isSame = HOST_STATE.every((column) => state[column] === row[column]);
        return isSame ? [] : [{ ...row, ...state }];
      });
      const width = HOST_COLUMNS.length;
      await inParts(
        changed,
        (part) =>
          // Every row is there: this only updates.
          query(
            `INSERT INTO plan_hosts (plan_id, ${HOST_COLUMNS.join(', ')})
             VALUES ${part.map((_, i) => `($1, ${places(HOST_COLUMNS, i * width + 2)})`).join(', ')}
             ON CONFLICT (plan_id, host) DO UPDATE
             SET ${HOST_STATE.map((column) => `${column} = excluded.${column}`).join(', ')}`,
            [id, ...part.flatMap((row) => HOST_COLUMNS.map((column) => row[column]))]
          ),
        MAX_PLAN_HOSTS
      );
    },
    async freePlans(id, at) {
      // From the live plans, each by its key: the hosts of every plan there was are in this table.
      await query(
        `UPDATE plans SET freed_at = $1
         WHERE id <> $2 AND ${LIVE} AND EXISTS (
           SELECT 1 FROM plan_hosts AS given JOIN plan_hosts AS shared ON shared.host = given.host
           WHERE given.plan_id = $2 AND shared.plan_id = plans.id
         )`,
        [at, planNumber(id)]
      );
    },
    async setWork(id, work) {
      const set = new Set<string>();
      await inParts(
        [...work],
        async (part) => {
          const rows = await query(
            `UPDATE plan_hosts SET job = column2, note = column3
             FROM (VALUES ${part.map((_, i) => `($${3 * i + 2}, $${3 * i + 3}, $${3 * i + 4})`).join(', ')}) AS given
             WHERE plan_id = $1 AND host = column1 RETURNING host`,
            [planNumber(id), ...part.flatMap(([host, { job, note }]) => [host, job, note])]
          );
          for (const { host } of rows) set.add(host as string);
        },
        MAX_PLAN_HOSTS
      );
      needHosts(id, work.keys(), set);
    },
  };
}

/** `log` gets one line when the database stops answering, and one when it answers again. */
export function createRepository(db: Database, log: (line: string) => void): Repository {
  let answers = true;

  /** What `asked` gives. A refusal, or a doubt about a commit, says nothing of the database. */
  async function heard<T>(asked: Promise<T>): Promise<T> {
    let given: T;
    try {
      given = await asked;
    } catch (error) {
      if (error instanceof Outage) {
        if (answers) log(`the database does not answer: ${error.message}`);
        answers = false;
      }
      throw error;
    }
    if (!answers) log('the database answers again');
    answers = true;
    return given;
  }

  const query: Statements['query'] = (sql, params) => heard(db.query(sql, params));
  return {
    ...reads(query),
    async check() {
      // A table of BBUI's: a server that came back without them would answer a bare SELECT 1.
      await query('SELECT version FROM schema_migrations LIMIT 1');
    },
    write: (work) => heard(db.write((tx) => work({ ...reads(tx.query), ...writes(tx.query) }))),
    forgetOverwritten: () => db.forgetOverwritten(),
  };
}
