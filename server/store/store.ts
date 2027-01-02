// The store's operations on the database: the rules of src/store/ on the repository's rows. A
// write is one transaction, which reads the clock once, so that the entries follow each other in
// the order of their times.
import type { JournalQuery } from '../../src/data/model';
import { expand, fold, NodesetError } from '../../src/data/nodeset';
import type { PlanInput } from '../../src/data/plans';
import type { ActionRecord } from '../../src/data/runAction';
import type { StoreRole } from '../../src/data/source';
import type {
  BbuiBoard,
  BbuiHostRecord,
  BbuiJournalPage,
  BbuiLogbookPost,
  BbuiRecords,
  BbuiThread,
} from '../../src/data/wire';
import { boardFrom, buildBoard, newsFrom, oldestTimeOut, plansFrom } from '../../src/store/board';
import {
  checkActionRecord,
  checkClaim,
  checkEnded,
  checkFirstSeen,
  checkNote,
  checkPlan,
  checkPlanChange,
  checkRelease,
  logbookFields,
  needKnown,
  needPlan,
  needUser,
  planConflictError,
} from '../../src/store/checks';
import {
  claimEvent,
  leave,
  RELEASE,
  releaseOf,
  takeOf,
  type StoreClaim,
} from '../../src/store/claims';
import { NO_FIELDS, type StoreEntry } from '../../src/store/entries';
import { StoreError } from '../../src/store/errors';
import { firstSeenChange, type EndedKey } from '../../src/store/firstSeen';
import {
  cancelRefusal,
  endedNow,
  endRefusal,
  givesBack,
  newPlan,
  planEvent,
  startedNow,
  startRefusal,
  type StorePlan,
} from '../../src/store/plans';
import { hostRecord, journalPage, newestRecords, threadOf } from '../../src/store/reads';
import { checkRemoval, removalEvent } from '../../src/store/removal';
import { needAdmin, needReader, needWriter } from '../../src/store/roles';
import type { PlanRow, Reads, Repository, Writes } from '../db/repository';
import { NoInventory, type Inventory } from './inventory';

/** Who asks. `authorization` is the header they sent: the packs are asked with it. */
export type Caller = { user: string; role: StoreRole; authorization: string };

/** Nothing runs the plans of this site. The message is the 503's. */
export class NoWorker extends Error {
  constructor() {
    super('BBUI runs no plan here: its service account is not set.');
  }
}

/**
 * The store as `src/store/operations.ts` describes it, for the caller of each operation. A refusal
 * rejects with a `StoreError`, and changes nothing. Every operation may reject with an `Outage`;
 * a write also with a `CommitUnknown`, and one that names a host, but for a release, with a
 * `NoInventory`. A new plan and a start reject with a `NoWorker` on a site that runs none.
 */
export type ServerStore = {
  revision(): Promise<number>;
  host(who: Caller, name: string): Promise<BbuiHostRecord>;
  board(who: Caller, today: number): Promise<BbuiBoard>;
  journal(who: Caller, q: JournalQuery): Promise<BbuiJournalPage>;
  thread(who: Caller, hosts: string[], since: number): Promise<BbuiThread>;
  records(who: Caller, hosts: string[]): Promise<BbuiRecords>;
  addNote(who: Caller, hosts: string[], text: string): Promise<StoreEntry>;
  addLogbookEntry(who: Caller, host: string, entry: BbuiLogbookPost): Promise<StoreEntry>;
  recordAction(who: Caller, record: ActionRecord): Promise<StoreEntry>;
  /** The entry, without its text, whose bytes stay in the files until `forgetRemoved`. */
  removeText(who: Caller, id: string, reason: string): Promise<StoreEntry>;
  /** `Database.forgetOverwritten`, to call after a removal: it can take long, or be killed. */
  forgetRemoved(): Promise<void>;
  /** The new claim, or null when nothing was left to take. */
  claim(who: Caller, hosts: string[], takeOver: boolean): Promise<StoreClaim | null>;
  /** The hosts let go of. */
  release(who: Caller, hosts: string[]): Promise<string[]>;
  /** The time of the visit, ms. */
  markRead(who: Caller): Promise<number>;
  reportFirstSeen(
    who: Caller,
    at: number,
    keys: string[],
    ended: EndedKey[],
    heldOnly?: boolean
  ): Promise<void>;
  plan(who: Caller, input: PlanInput): Promise<StorePlan>;
  cancelPlan(who: Caller, id: string, reason: string): Promise<StorePlan>;
  endPlan(who: Caller, id: string, reason: string): Promise<StorePlan>;
  startPlan(who: Caller, id: string): Promise<StorePlan>;
};

type Rows = Reads & Writes;

/**
 * Throws, `invalid`, for hosts that could not be read back once written. An entry keeps them folded,
 * and `expand` limits the names of a bracket: pieces that pass one by one may join in one that does
 * not.
 */
function needReadable(hosts: string[]): void {
  try {
    expand(fold(hosts));
  } catch (error) {
    if (error instanceof NodesetError) throw new StoreError('invalid', error.message);
    throw error;
  }
}

/** Takes the hosts out of the claims `held`. */
async function leaveClaims(rows: Rows, held: StoreClaim[], hosts: string[]): Promise<void> {
  const kept = new Set(leave(held, hosts));
  await rows.leaveClaims(
    hosts,
    held.filter((claim) => !kept.has(claim))
  );
}

export function createServerStore(deps: {
  repository: Repository;
  inventory: Inventory;
  plans: {
    /** Whether the site has a worker, which runs them. */
    isRun: boolean;
    /** As `createSlurmNodes` gives them. */
    slurmNodes(authorization: string): Promise<ReadonlySet<string>>;
  };
  now(): number;
}): ServerStore {
  const { repository, inventory, plans, now } = deps;

  /**
   * Which hosts the cluster has, or every one when no list was ever read: for what must go on though
   * the packs are down.
   */
  const knownOrAny = (hosts: string[], authorization: string): ReturnType<Inventory['knows']> =>
    inventory.knows(hosts, authorization).catch((error: unknown) => {
      if (error instanceof NoInventory) return () => true;
      throw error;
    });

  /**
   * A write on hosts, `known` saying which the cluster has. The role comes first: a write
   * that will be refused asks the packs nothing. They are asked before the transaction, which
   * holds up the other writes.
   */
  async function writeOn<T>(
    who: Caller,
    hosts: string[],
    work: (rows: Rows, known: (host: string) => boolean, at: number) => Promise<T>,
    ask = inventory.knows
  ): Promise<T> {
    needWriter(who);
    let known = (_: string) => false;
    // With no host there is nothing to ask: a silence with no host matcher is recorded after it
    // has gone, whatever the packs answer.
    if (hosts.length > 0) {
      needReadable(hosts);
      known = await ask(hosts, who.authorization);
    }
    return repository.write((rows) => work(rows, known, now()));
  }

  async function add(rows: Rows, entry: Omit<StoreEntry, 'id'>): Promise<StoreEntry> {
    const added = await rows.addEntry(entry);
    await rows.moveRevision();
    return added;
  }

  /** Before a write that waits for the worker. The role comes first, as everywhere. */
  function needWorker(who: Caller): void {
    needWriter(who);
    if (!plans.isRun) throw new NoWorker();
  }

  /**
   * A person's change to a plan, which `change` refuses, or gives with the event of its entry. Not
   * through `writeOn`: a plan must stop though the packs are down.
   */
  async function changePlan(
    who: Caller,
    id: string,
    change: (
      plan: PlanRow,
      at: number
    ) => { refused: string | null; moved: Partial<PlanRow>; action: string; text: string }
  ): Promise<StorePlan> {
    needWriter(who);
    return repository.write(async (rows) => {
      const plan = needPlan(await rows.plan(id), id);
      const at = now();
      const { refused, moved, action, text } = change(plan, at);
      if (refused !== null) throw new StoreError('conflict', refused);
      const changed = { ...plan, ...moved };
      await rows.savePlan(changed);
      // Its end was due, and it has nothing to bring back: those that waited for it are free.
      if (givesBack(plan, at) && !givesBack(changed, at)) await rows.freePlans(id, at);
      await add(rows, planEvent(plan, plan.hosts, action, text, who.user, at));
      return changed;
    });
  }

  return {
    revision: () => repository.revision(),

    async host(who, name) {
      // A host page opens though the packs are down.
      const known = await knownOrAny([name], who.authorization);
      const entries = await repository.entriesOn([name]);
      const claims = await repository.claims();
      // A host that left the cluster keeps what was written about it.
      const hasTrace = entries.length > 0 || claims.some(({ hosts }) => hosts.includes(name));
      needKnown([name], (host) => hasTrace || known(host));
      return hostRecord({ entries, claims }, name, who);
    },

    async board(who, today) {
      // First: after a write that comes between two reads, the board has the older revision, and the
      // page asks again.
      const revision = await repository.revision();
      const at = now();
      const visit = await repository.lastVisit(who.user);
      const from = boardFrom(at);
      const recent = await repository.entriesSince(from);
      // The titles of its returns: what was written while a node was out, for months at times.
      const out = oldestTimeOut(recent, visit, today, at);
      const older = out !== null && out < from ? await repository.entriesSince(out, from) : [];
      return buildBoard(
        {
          entries: [...recent, ...older],
          news: await repository.newsSince(newsFrom(visit, at), who.user),
          claims: await repository.claims(),
          plans: await repository.plans({ since: plansFrom(at) }),
          lastVisit: new Map(visit === null ? [] : [[who.user, visit]]),
          firstSeen: await repository.firstSeen(),
          revision,
        },
        who,
        today,
        at
      );
    },

    async journal(who, q) {
      needReader(who);
      return journalPage(await repository.entriesSince(q.since), q);
    },

    async thread(who, hosts, since) {
      needReader(who);
      return threadOf(await repository.entriesOn(hosts, since), hosts, since);
    },

    async records(who, hosts) {
      needReader(who);
      return newestRecords(await repository.entriesOn(hosts), hosts);
    },

    addNote: (who, hosts, text) =>
      writeOn(who, hosts, (rows, known, at) => {
        const kept = checkNote(hosts, text, who.user, known);
        const entry = { kind: 'note', hosts, action: null, text: kept, ...NO_FIELDS } as const;
        return add(rows, { ...entry, by: who.user, at });
      }),

    addLogbookEntry: (who, host, entry) =>
      writeOn(who, [host], (rows, known, at) => {
        const fields = logbookFields(host, entry, who.user, known);
        return add(rows, {
          kind: 'logbook',
          hosts: [host],
          action: null,
          ...fields,
          by: who.user,
          at,
        });
      }),

    recordAction: (who, record) =>
      writeOn(who, record.hosts, (rows, known, at) => {
        const kept = checkActionRecord(record, who.user, at, known);
        return add(rows, {
          kind: 'action',
          hosts: kept.hosts,
          action: kept.action,
          text: kept.text,
          ...NO_FIELDS,
          by: who.user,
          at,
          outSince: kept.outSince,
          batches: kept.batches,
        });
      }),

    // Not through `writeOn`: a secret must go though the packs are down, or its node has left them.
    async removeText(who, id, reason) {
      needAdmin(who);
      return repository.write(async (rows) => {
        const { entry, reason: kept } = checkRemoval(await rows.entry(id), id, reason);
        const removed = { by: who.user, at: now(), reason: kept };
        await rows.removeText(id, removed);
        await add(rows, removalEvent(entry, kept, who.user, removed.at));
        return { ...entry, text: '', removed };
      });
    },

    forgetRemoved: () => repository.forgetOverwritten(),

    claim: (who, hosts, takeOver) =>
      writeOn(who, hosts, async (rows, known, at) => {
        checkClaim(hosts, who.user, known);
        const held = await rows.claims();
        const take = takeOf(held, hosts, who.user, takeOver);
        if (take === null) return null;
        await leaveClaims(rows, held, take.hosts);
        const claim = await rows.addClaim({ hosts: take.hosts, by: who.user, since: at });
        await add(rows, claimEvent(take.hosts, take.action, '', who.user, at));
        return claim;
      }),

    release: (who, hosts) =>
      writeOn(
        who,
        hosts,
        async (rows, known, at) => {
          const held = await rows.claims();
          // A host may have left the cluster while somebody held it.
          const claimed = new Set(held.flatMap((claim) => claim.hosts));
          checkRelease(hosts, who.user, (host) => known(host) || claimed.has(host));
          const mine = releaseOf(held, hosts, who.user);
          await leaveClaims(rows, held, mine);
          await add(rows, claimEvent(mine, RELEASE, '', who.user, at));
          return mine;
        },
        // Whoever holds a host can always let go of it.
        knownOrAny
      ),

    // A viewer has a last visit too.
    async markRead(who) {
      needUser(who.user, 'A visit');
      return repository.write(async (rows) => {
        const at = now();
        await rows.setLastVisit(who.user, at);
        await rows.moveRevision();
        return at;
      });
    },

    async reportFirstSeen(who, at, keys, ended, heldOnly) {
      needWriter(who);
      // As the database keeps them: a key it changed would look new in every report.
      const sent = keys.map((key) => key.toWellFormed());
      const over = ended.map(({ key, at }) => ({ key: key.toWellFormed(), at }));
      await repository.write(async (rows) => {
        const time = now();
        const since = checkFirstSeen(at, sent, time);
        const { gone, fresh, kept } = firstSeenChange(
          await rows.firstSeen(),
          sent,
          checkEnded(over, time),
          time,
          heldOnly
        );
        await rows.dropFirstSeen(gone);
        await rows.sendFirstSeen([...fresh, ...kept], since, time);
        // The board shows the times alone, not when a key was last sent.
        if (gone.length > 0 || fresh.length > 0) await rows.moveRevision();
      });
    },

    async plan(who, input) {
      needWorker(who);
      let slurm: ReadonlySet<string> = new Set();
      return writeOn(
        who,
        input.hosts,
        async (rows, known, at) => {
          const id = await rows.nextPlanId();
          const hosts = checkPlan(input, id, who.user, at, known);
          const live = await rows.plans('live');
          const asked = { ...input, hosts };
          const conflict = planConflictError(live, asked, (host) => slurm.has(host), at);
          if (conflict !== null) throw conflict;
          const plan = newPlan(input, id, hosts, who.user, at);
          // Before its entry, which names it.
          await rows.addPlan(plan);
          await add(rows, planEvent(plan, hosts, 'created', plan.reason, who.user, at));
          return plan;
        },
        async (hosts, authorization) => {
          const known = inventory.knows(hosts, authorization);
          // No other kind needs a Slurm node: it is taken though Slurm does not answer.
          if (input.kind !== 'drain') return known;
          const [isKnown, nodes] = await Promise.all([known, plans.slurmNodes(authorization)]);
          slurm = nodes;
          return isKnown;
        }
      );
    },

    cancelPlan: (who, id, reason) =>
      changePlan(who, id, (plan, at) => {
        checkPlanChange(reason, who.user);
        // A step under way may still take nodes: the worker closes it, then brings them back.
        const returning = plan.drainRan || plan.step !== null;
        const returningAt = returning ? at : null;
        return {
          refused: cancelRefusal(plan),
          moved: { state: 'cancelled', cancelledAt: at, returning, returningAt },
          action: 'cancelled',
          text: reason.trim(),
        };
      }),

    endPlan: (who, id, reason) =>
      changePlan(who, id, (plan, at) => {
        checkPlanChange(reason, who.user);
        return {
          refused: endRefusal(plan),
          moved: { ...endedNow(plan, at), returning: true },
          action: 'end now',
          text: reason.trim(),
        };
      }),

    async startPlan(who, id) {
      needWorker(who);
      return changePlan(who, id, (plan, at) => {
        needUser(who.user, 'A plan change');
        return {
          refused: startRefusal(plan, at),
          moved: startedNow(plan, at),
          action: 'start now',
          text: '',
        };
      });
    },
  };
}
