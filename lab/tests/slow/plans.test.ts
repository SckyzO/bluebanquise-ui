import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { expand } from '../../../src/data/nodeset';
import type {
  BbuiPlan,
  SlurmHosts,
  SupervisionEvents,
  SupervisionHostDetail,
} from '../../../src/data/wire';
import { bbui, bbuiPlans, call, HTTP, PASSWORDS, planEntries, resetWorld, stopPlans } from '../lab';

// A planned maintenance from its plan to its end: BBUI's worker drains the nodes, puts them in
// maintenance, probes them once the plan is ended, and brings them back. In a new world each of these
// nodes runs a job, and has no fault: they are still draining when their maintenance starts, as the
// plan waits for no job.

const NODES = 'c[065-068]';
const REASON = 'Firmware update';
const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };

const startAgain = async () => {
  await stopPlans(NODES);
  await resetWorld();
};
beforeAll(startAgain);
afterAll(startAgain);

async function pack<T>(path: string): Promise<T> {
  const res = await call(`${HTTP}/webui/${path}`, jdoe);
  expect(res.status).toBe(200);
  return (await res.json()) as T;
}

/** What Slurm says of each node: whether it is drained or draining, and why. */
async function drains(): Promise<{ host: string; isOut: boolean; reason: string | null }[]> {
  const { hosts } = await pack<SlurmHosts>('slurm/api/hosts');
  const isNode = new Set(expand(NODES));
  return hosts
    .filter(({ host }) => isNode.has(host))
    .map(({ host, slurm_state: state, reason }) => ({
      host,
      isOut: state.startsWith('drain'),
      reason,
    }));
}
const drained = (isOut: boolean, reason: string) =>
  expand(NODES).map((host) => ({ host, isOut, reason }));

const onEach = <T>(read: (host: string) => Promise<T>) => Promise.all(expand(NODES).map(read));
const detailOf = (host: string) => pack<SupervisionHostDetail>(`supervision/api/hosts/${host}`);
async function maintenances() {
  const details = await onEach(detailOf);
  return details.map(({ maintenance: { active, by, reason } }) => ({ active, by, reason }));
}

/** BBUI wants a start 5 minutes ahead at least, when it gets the plan. */
const LEAD = 310_000;
// The worker looks at its plans every 10 s, and Slurm's pack reads Slurm every 30 s: after a drain or
// a resume, the next step waits for that read. The rest is a margin.
const DRAIN_POLL = LEAD + 60_000;
const START_POLL = 120_000;
const RETURN_POLL = 240_000;
const EVERY = { interval: 2_000 };
// Those polls, one after the other, and the calls around them.
const PLAN_TIMEOUT = DRAIN_POLL + START_POLL + RETURN_POLL + 60_000;

describe('a planned maintenance', () => {
  it(
    'takes its nodes out at its time, and brings them back once it is ended',
    async () => {
      const startsAt = Date.now() + LEAD;
      const times = {
        drain_at: new Date(startsAt).toISOString(),
        starts_at: new Date(startsAt).toISOString(),
        ends_at: new Date(startsAt + 3_600_000).toISOString(),
      };
      const made = await bbui('plans', {
        kind: 'maintenance',
        hosts: NODES,
        reason: REASON,
        ...times,
        assignee: 'mlefevre',
      });
      expect(made.status, await made.clone().text()).toBe(201);
      const { id } = (await made.json()) as BbuiPlan;
      const signed = `${REASON} (plan ${id}, jdoe)`;
      const stateOf = async () => (await bbuiPlans()).find((plan) => plan.id === id)?.state;
      expect(await stateOf()).toBe('scheduled');
      expect(await drains()).toEqual(drained(false, ''));

      await expect
        .poll(drains, { timeout: DRAIN_POLL, ...EVERY })
        .toEqual(drained(true, `[bbui] ${signed}`));
      expect(Date.now()).toBeGreaterThanOrEqual(startsAt);
      await expect.poll(stateOf, { timeout: START_POLL, ...EVERY }).toBe('running');
      const held = { active: true, by: 'bbui', reason: signed };
      expect(await maintenances()).toEqual(expand(NODES).map(() => held));

      const ended = await bbui(`plans/${id}/end`, { reason: 'Firmware installed' });
      expect(ended.status, await ended.clone().text()).toBe(200);
      await expect.poll(stateOf, { timeout: RETURN_POLL, ...EVERY }).toBe('ended');
      expect(await drains()).toEqual(drained(false, ''));

      const entries = await planEntries(id);
      expect(entries.map(({ action, author, text }) => [action, author, text])).toEqual([
        ['created', 'jdoe', REASON],
        ['drained', 'bbui', signed],
        ['Start maintenance', 'bbui', signed],
        ['end now', 'jdoe', 'Firmware installed'],
        ['End maintenance', 'bbui', signed],
        ['Resume', 'bbui', signed],
        ['ended', 'bbui', signed],
      ]);
      expect(entries.map(({ hosts }) => hosts)).toEqual(entries.map(() => NODES));

      // The Journal has no line for a probe: Supervision says that each node had one between the end
      // of the plan and that of its maintenance, and that it passed.
      const endAt = Date.parse(entries[3]!.created_at);
      await onEach(async (host) => {
        const { summary } = await detailOf(host);
        expect(summary).toMatchObject({ host, maintenance: false, latched: false, failed: [] });
        const probedAt = Date.parse(summary.last_probe!);
        expect(probedAt).toBeGreaterThan(endAt);
        const { events } = await pack<SupervisionEvents>(`supervision/api/hosts/${host}/events`);
        const own = events.filter(({ message }) => message === signed);
        expect(own.map(({ kind, by }) => [kind, by])).toEqual([
          ['MaintenanceStart', 'bbui'],
          ['MaintenanceEnd', 'bbui'],
        ]);
        expect(Date.parse(own[1]!.time)).toBeGreaterThanOrEqual(probedAt);
      });
    },
    PLAN_TIMEOUT
  );
});
