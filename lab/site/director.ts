import { fold } from '../../src/data/nodeset';
import type { Actions } from '../../src/data/source';
import { createStoreHttp } from '../../src/data/storeHttp';
import { createDirector, type Director } from '../../src/sim/director';
import { power } from '../../src/sim/operation';
import { SCENARIOS, type ScenarioStore } from '../../src/sim/scenarios';
import { drain, resume } from '../../src/sim/slurm-actions';
import { ack, maintStart, maintStop, probe } from '../../src/sim/supervision';
import type { World } from '../../src/sim/world';
import { minute } from '../../src/store/entries';
import { Unconfirmed } from '../../src/store/errors';
import type { Awaitable, PlanOperations, StoreOperations } from '../../src/store/operations';
import { describeError } from './health';
import type { WorldRef } from './world';

// The lab's Director: the simulator's, with the lab's environment. A step is applied to the world as
// the packs' API applies a request, and each action leaves its AUDIT line.

/** The time between two steps on autoplay: long enough for real rules to fire. */
export const LAB_AUTOPLAY_MS = 45_000;

const SILENCES = 'In the lab, silences go to Alertmanager';

/** The packs' actions on the world `world` gives at each call, so a reset is followed. */
export function labActions(world: () => World): Actions {
  return {
    ack: (hosts, reason, user) => ack(world(), hosts, reason, user).id,
    maintStart: (hosts, reason, user) => maintStart(world(), hosts, reason, user).id,
    maintStop: (hosts, reason, user) => maintStop(world(), hosts, reason, user).id,
    probe: (hosts, user) => probe(world(), hosts, user).id,
    drain: (hosts, reason, user) => drain(world(), hosts, reason, user).id,
    resume: (hosts, user) => resume(world(), hosts, user).id,
    power: (hosts, action, user) => power(world(), hosts, action, user).id,
    silence() {
      throw new Error(SILENCES);
    },
    expireSilence() {
      throw new Error(SILENCES);
    },
  };
}

// Past the 5 s that BBUI gives the packs, so that its own answer says why.
const BBUI_TIMEOUT_MS = 10_000;

/** What the scenarios write in BBUI. */
export type BbuiWrites = Pick<StoreOperations, 'claim' | 'addLogbookEntry'> &
  Pick<PlanOperations, 'plan' | 'endPlan'>;

/** The scenario's plan, as BBUI took it. */
type LabPlan = { id: string; user: string; startsAt: number };

/**
 * The store of the BBUI at `url` (compose.yml gives its base path), as a user of lab/users, whose
 * password is their name and `-lab`.
 */
export const bbuiStore = (url: string) => (user: string) =>
  createStoreHttp(async (path, init) => {
    const timeout = AbortSignal.timeout(BBUI_TIMEOUT_MS);
    const response = await fetch(`${url}/webui/bbui/api/v1/${path}`, {
      ...init,
      headers: { ...init.headers, Authorization: `Basic ${btoa(`${user}:${user}-lab`)}` },
      signal: init.signal ? AbortSignal.any([timeout, init.signal]) : timeout,
    });
    return {
      status: response.status,
      etag: response.headers.get('etag'),
      text: () => response.text(),
    };
  });

/** Why the scenario ends its plan, as BBUI's Journal keeps it. */
const END_REASON = 'The update is done';

/**
 * The scenarios' store writes. They go to BBUI, as the user `bbui` is given. A step does not wait:
 * they are sent, what they give is not known yet, and a refusal, a write that may have been saved,
 * or a claim that takes nothing, is one line of the log. BBUI runs the plan at its own times: nobody
 * can move its start, so that step only says when it comes.
 */
export function labStore(
  bbui: (user: string) => BbuiWrites,
  log: (line: string) => void
): ScenarioStore {
  // The plan of the last run, null when BBUI has not said that it took it. The scenario ends this one
  // alone: a plan in its way may be of a person, or of a run before a reset.
  let planned: Promise<LabPlan | null> = Promise.resolve(null);

  /** Gives what `write` gives, or null once the log has said why there is nothing. */
  async function send<T>(what: string, write: () => Awaitable<T>): Promise<T | null> {
    try {
      return await write();
    } catch (error) {
      const isUnsure = error instanceof Unconfirmed;
      // What was lost says more than the sentence written for the pages.
      const why = describeError(isUnsure ? error.cause : error, BBUI_TIMEOUT_MS);
      log(`BBUI did not ${isUnsure ? 'confirm' : 'take'} ${what}: ${why}`);
      return null;
    }
  }

  /** Does `act` on the plan of this run, or says that there is none to `verb`. */
  async function onPlan(verb: string, act: (plan: LabPlan) => unknown): Promise<void> {
    const plan = await planned;
    if (plan !== null) await act(plan);
    else log(`no plan to ${verb}: BBUI has not said that it took the one of the first step`);
  }

  return {
    claim(hosts, user, takeOver) {
      const what = `${user}'s claim on ${fold(hosts)}`;
      void send(what, async () => {
        const taken = await bbui(user).claim(hosts, takeOver);
        if (taken.length === 0) log(`BBUI took nothing for ${what}: someone holds it already`);
      });
      return [];
    },
    addLogbookEntry(host, entry, user) {
      const write = () => bbui(user).addLogbookEntry(host, entry);
      void send(`${user}'s logbook entry on ${host}`, write);
      return '';
    },
    plan(input, user) {
      const { hosts, startsAt } = input;
      planned = send(`${user}'s plan on ${fold(hosts)}`, async () => {
        return { id: await bbui(user).plan(input), user, startsAt };
      });
      return '';
    },
    planStarts() {
      void onPlan('start', ({ id, startsAt }) => {
        const at = `${minute(startsAt)} UTC`;
        log(`BBUI starts plan ${id} by itself, at ${at}: the step moves nothing`);
      });
    },
    planEnds() {
      void onPlan('end', ({ id, user }) =>
        send(`the end of plan ${id}`, () => bbui(user).endPlan(id, END_REASON))
      );
    },
  };
}

type Deps = {
  ref: WorldRef;
  now(): number;
  store: ScenarioStore;
  /** The world changed: arm the clock, print the new lines. */
  afterWrite(): void;
};

export function createLabDirector({ ref, now, store, afterWrite }: Deps): Director {
  return createDirector(
    {
      // The plans here are BBUI's, whose worker nothing stops: it misses none.
      scenarios: SCENARIOS.filter((s) => s.id !== 'missed'),
      world: ref.get,
      run: (request) => request.send(labActions(ref.get)),
      store,
      publish: afterWrite,
      rebuild() {
        ref.renew(now());
      },
      // BBUI has its own login in the lab: the Director has nobody to identify.
      identify() {},
    },
    LAB_AUTOPLAY_MS
  );
}
