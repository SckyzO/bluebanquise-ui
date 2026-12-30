import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_ALERTS, DEFAULT_HOST_RULES } from '../../src/data/alertRules';
import type { PlanInput } from '../../src/data/plans';
import { advance, createWorld, type World } from '../../src/sim/world';
import { newPlan } from '../../src/store/plans';
import { openDatabase } from '../db/database';
import { createRepository, type PlanRow, type Repository } from '../db/repository';
import { createClaimStep } from '../worker/claims';
import { createLease } from '../worker/lease';
import { createPackClient } from '../worker/packs';
import { createPlanStep } from '../worker/plans';
import { createReads, type Seen } from '../worker/reads';
import { createSlurmSeenStep } from '../worker/slurmSeen';
import { playedPacks } from './packs';

export const CLUSTER_NOW = Date.UTC(2026, 11, 28, 9);
const TICK_MS = 10_000;
export const MINUTE = 60_000;

type Call = { method: string; path: string; body: unknown };
/** Answers a call in the place of the packs, or does something before they do. */
type Intercept = (call: Call) => Response | void | Promise<Response | void>;

/** A world with nothing out of production, no job of the packs, and no plan of its own. */
export function quietWorld(): World {
  const world = createWorld(CLUSTER_NOW);
  for (const { slurm, sup } of world.hosts) {
    if (slurm !== null) Object.assign(slurm, { drain: false, down: false, reason: '' });
    Object.assign(sup, { maintenance: null, latched: false, failed: {} });
  }
  world.actions = [];
  Object.assign(world.bbui, { plans: [], entries: [], claims: [], nextId: 1 });
  return world;
}

/**
 * A server's worker on a new database, with the packs of a world played inside the process: its
 * ticks, its rounds, its lease, and one clock for all of them. The caller moves it.
 */
export async function startCluster() {
  const dir = mkdtempSync(join(tmpdir(), 'bbui-cluster-'));
  const world = quietWorld();
  const played = playedPacks(world);
  const site = {
    at: CLUSTER_NOW,
    /** What the worker asked of the packs. */
    calls: [] as Call[],
    intercept: (() => {}) as Intercept,
    /** Runs after each write of the worker that the database took. */
    written: () => {},
    prometheus: () => Response.json({ status: 'success', data: { alerts: [] } }),
    /** The plans that no write can save. */
    breaking: new Set<string>(),
    lines: [] as string[],
    audits: [] as string[],
  };
  const now = () => site.at;
  const db = await openDatabase(
    { engine: 'sqlite', path: join(dir, 'bbui.db') },
    { appVersion: '0.5.0', now, log: () => {} }
  );
  const repository = createRepository(db, () => {});
  const watched: Repository = {
    ...repository,
    async write(work) {
      const result = await repository.write((rows) =>
        work({
          ...rows,
          savePlan(plan) {
            if (site.breaking.has(plan.id)) throw new Error(`unlucky ${plan.id}`);
            return rows.savePlan(plan);
          },
        })
      );
      site.written();
      return result;
    },
  };

  const fetch: typeof globalThis.fetch = async (input, init) => {
    const { pathname } = new URL(String(input));
    if (pathname === '/api/v1/alerts') return site.prometheus();
    if (pathname === '/api/v2/alerts') return Response.json([]);
    const call = {
      method: init?.method ?? 'GET',
      path: pathname.slice('/webui/'.length) + new URL(String(input)).search,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    };
    site.calls.push(call);
    return (await site.intercept(call)) ?? played(input, init);
  };

  let started = 0;
  /** A server that has just started. */
  function start() {
    const stop = new AbortController();
    const log = (line: string) => void site.lines.push(line);
    const audit = (line: string) => void site.audits.push(line);
    const lease = createLease({ repository: watched, holder: `server ${++started}`, now });
    const packs = createPackClient({
      packsUrl: 'http://packs.invalid/webui',
      service: { passwordFile: '/run/secret' },
      fetch,
      readFile: () => 'bbui-pw',
      now,
      mayWrite: () => lease.fresh(),
      log,
      stop: stop.signal,
    });
    const reads = createReads({
      packs,
      alertmanager: 'http://am.invalid',
      prometheus: 'http://prometheus.invalid',
      fetch,
      rules: { ...DEFAULT_HOST_RULES, ...DEFAULT_ALERTS },
      now,
      log,
      stop: stop.signal,
    });
    const claims = createClaimStep({ lease, repository, now, audit });
    const slurmSeen = createSlurmSeenStep({ lease, answeredAt: reads.slurmAnsweredAt });
    const plans = createPlanStep({
      lease,
      repository,
      packs,
      pack: (name) => reads.pack(name),
      now,
      audit,
      log,
      stop: stop.signal,
    });
    const steps = [claims, slurmSeen, plans];
    return { stop, lease, packs, reads, steps, ticks: 0, seen: null as Seen | null };
  }
  let server = start();

  /** The time of the last tick, and how far BBUI's clock is behind that of the packs since it was set back. */
  let lastAt = CLUSTER_NOW;
  let behind = 0;
  /** A tick, now. */
  async function tick(): Promise<void> {
    // The packs go on, on their own clock.
    if (site.at < lastAt) behind += lastAt - site.at;
    lastAt = site.at;
    if (site.at + behind > world.now) advance(world, site.at + behind);
    if (!(await server.lease.hold())) throw new Error('another server has the lease');
    if (server.ticks++ % 3 === 0) server.seen = await server.reads.read();
    for (const step of server.steps) await step(server.seen);
  }

  return {
    site,
    world,
    played,
    repository,
    tick,
    server: () => server,
    /** Ticks every 10 s for as long, the first one 10 s from now. */
    async run(ms: number): Promise<void> {
      for (const end = site.at + ms; site.at < end;) {
        site.at = Math.min(end, site.at + TICK_MS);
        await tick();
      }
    },
    /** Time that passes during a call: the lease is renewed meanwhile, as in a server. */
    async pass(ms: number): Promise<void> {
      site.at += ms;
      await server.lease.hold();
    },
    /** Stops the server, and starts another one on the same database. */
    async restart(): Promise<void> {
      server.stop.abort();
      await server.lease.release();
      server = start();
    },
    /** Plans on `hosts` as alice: a drain in 1 minute and a start in 5, for an hour, unless said. */
    plan: (hosts: string[], input: Partial<PlanInput> = {}): Promise<string> =>
      repository.write(async (rows) => {
        const id = await rows.nextPlanId();
        await rows.addPlan(newPlan(planInput(site.at, hosts, input), id, hosts, 'alice', site.at));
        return id;
      }),
    row: async (id: string): Promise<PlanRow> => (await repository.plan(id))!,
    /** Changes the row of a plan, as a person's write would. */
    change: (id: string, changes: Partial<PlanRow>): Promise<void> =>
      repository.write(async (rows) => rows.savePlan({ ...(await rows.plan(id))!, ...changes })),
    /** The entries of the plans, oldest first. */
    entries: async () => (await repository.entriesSince(0)).reverse(),
    /** The writes that the packs were asked for: "POST slurm/api/drain". */
    writes: () =>
      site.calls
        .filter(({ method }) => method !== 'GET')
        .map(({ method, path }) => `${method} ${path}`),
    async close(): Promise<void> {
      server.stop.abort();
      await db.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export type Cluster = Awaited<ReturnType<typeof startCluster>>;

/** What alice asks for at `at`. */
export const planInput = (at: number, hosts: string[], input: Partial<PlanInput>): PlanInput => ({
  kind: 'maintenance',
  hosts,
  reason: 'PDU swap',
  drainAt: at + MINUTE,
  startsAt: at + 5 * MINUTE,
  endsAt: at + 65 * MINUTE,
  assignee: 'mlefevre',
  ...input,
});
