// What the packs say of the nodes of a plan, for the worker to act on.
import { PACK_NAMES } from '../../src/data/actionNames';
import { expand, NodesetError } from '../../src/data/nodeset';
import { slurmOf } from '../../src/data/normalize/summaries';
import { isStale } from '../../src/data/rules';
import type { PackJob, SupervisionHostDetail, SupervisionHosts } from '../../src/data/wire';
import { minute } from '../../src/store/checks';
import type { PlanNode } from '../../src/store/plans';
import type { PlanRow } from '../db/repository';
import { isHostList, slurmListOf } from '../store/inventory';
import { isOwnSilence, type Answer, type PackClient } from './packs';
import type { PlanPack, Presence } from './reads';
import type { TakeOut } from './under';

/** How many hosts Supervision is asked for at once, one a call. */
export const AT_ONCE = 8;
/** The most jobs that Slurm's pack lists: with fewer, it has listed them all. */
const MAX_JOBS = 50;
/**
 * How long Slurm's pack counts as there after its last answer, though it is not found, ms: time to put
 * it back, a week-end included. The site does without it from then on.
 */
const SLURM_GONE_MS = 7 * 86_400_000;

/** No answer of `pack` to act on, and why, as an entry says it. */
export type Silent = { silent: string; pack: PlanPack };

/** A job of Slurm's pack, and the nodes of its set: null for a set that BBUI cannot read. */
export type SlurmJob = PackJob & { nodes: ReadonlySet<string> | null };

/**
 * The jobs of Slurm's pack, newest first. `since`: when the oldest of them started, ms, when there
 * may be older ones that the pack did not list; null when it listed them all.
 */
export type Jobs = { listed: readonly SlurmJob[]; since: number | null };

/**
 * What the packs say now of the plan's hosts. `unanswered`: those in a maintenance, when Supervision
 * did not say whose, and why.
 */
export type Nodes = {
  nodeOf(host: string): PlanNode;
  isSlurm(host: string): boolean;
  unanswered: ReadonlyMap<string, string>;
  jobs: Jobs;
  /** When the pack last read Slurm, ms, on its own clock. */
  slurmAsOf: number;
  /** When BBUI asked, ms: the packs say nothing of what was done after it. */
  readAt: number;
};

/**
 * No answer of `pack`. `silent`, when the client gave it, is a line of the log, unless BBUI or its
 * account is why.
 */
export const silentOf = (pack: PlanPack, silent = ''): Silent => ({
  pack,
  silent: isOwnSilence(silent) ? silent : `${PACK_NAMES[pack]} did not answer`,
});

/** `names` in groups of `size`, in their order. */
export function groupsOf(names: readonly string[], size: number): string[][] {
  const groups: string[][] = [];
  for (let from = 0; from < names.length; from += size) {
    groups.push(names.slice(from, from + size));
  }
  return groups;
}

export const hostPath = (host: string) => `api/hosts/${encodeURIComponent(host)}`;

const isText = (value: unknown): value is string => typeof value === 'string';

function nodesOf({ hosts }: PackJob): SlurmJob['nodes'] {
  try {
    return new Set(expand(hosts ?? ''));
  } catch (error) {
    if (error instanceof NodesetError) return null;
    throw error;
  }
}

/** The jobs of Slurm's pack, newest first, 50 at most: of every node, or of `host`. */
export async function readJobs(
  packs: Pick<PackClient, 'get'>,
  host?: string
): Promise<Jobs | Silent> {
  const query = host === undefined ? '' : `?host=${encodeURIComponent(host)}`;
  const answer = await packs.get<{ jobs?: unknown } | null>('slurm', `api/jobs${query}`);
  if ('silent' in answer) return silentOf('slurm', answer.silent);
  const jobs = answer.body?.jobs;
  if (answer.status !== 200 || !Array.isArray(jobs)) return silentOf('slurm');
  const all = jobs as PackJob[];
  const isWhole = all.length < MAX_JOBS;
  return {
    listed: all.map((job) => ({ ...job, nodes: nodesOf(job) })),
    since: isWhole ? null : Math.min(...all.map(({ started }) => started * 1000)),
  };
}

/**
 * The same, for a drain. While a job runs on a set that BBUI cannot read, any node may be in it:
 * nothing can be said of them.
 */
export async function readJobsForDrain(
  packs: Pick<PackClient, 'get'>,
  host?: string
): Promise<Jobs | Silent> {
  const jobs = await readJobs(packs, host);
  if ('silent' in jobs) return jobs;
  const unread = jobs.listed.find(({ state, nodes }) => state === 'running' && nodes === null);
  if (unread === undefined) return jobs;
  const silent = `BBUI cannot read the node set of job ${unread.job}, which Slurm's pack still runs`;
  return { pack: 'slurm', silent };
}

/** The maintenance of a host, null for none, or why Supervision does not say. */
export async function readMaintenance(
  packs: Pick<PackClient, 'get'>,
  host: string
): Promise<PlanNode['maintenance'] | Silent> {
  const answer = await packs.get<Partial<SupervisionHostDetail>>('supervision', hostPath(host));
  if ('silent' in answer) return silentOf('supervision', answer.silent);
  // It has left Supervision since the list.
  if (answer.status === 404) return null;
  const said = answer.body?.maintenance;
  if (answer.status !== 200 || typeof said?.active !== 'boolean') {
    return silentOf('supervision');
  }
  return said.active ? { by: said.by ?? '', reason: said.reason ?? '' } : null;
}

/** By host, whether it is in maintenance. null when the answer is no such list. */
function maintenancesOf(answer: Answer<unknown>): ReadonlyMap<string, boolean> | null {
  if ('silent' in answer || answer.status !== 200 || !isHostList(answer.body)) return null;
  const { hosts } = answer.body as unknown as SupervisionHosts;
  const isKnown = hosts.every(({ maintenance }) => typeof maintenance === 'boolean');
  if (!isKnown) return null;
  return new Map(hosts.map(({ host, maintenance }) => [host, maintenance]));
}

/**
 * Whether the plan needs the pack: Supervision for a maintenance; Slurm for a Drain only plan, which
 * had a node there when it was made, and for one that has drained nodes, or asked for it.
 */
const needs = ({ kind, drained, step }: PlanRow, pack: PlanPack): boolean =>
  pack === 'slurm'
    ? kind === 'drain' || drained.length > 0 || step?.name === 'drain'
    : kind !== 'drain';

type Deps = {
  packs: Pick<PackClient, 'get' | 'fault'>;
  pack(name: PlanPack): Presence;
  /** When Slurm's pack last answered, ms; null when it never has. */
  slurmSeen(): Promise<number | null>;
  /** The time of day, ms. */
  now(): number;
};

/** What a step asks of the packs: what they say now of these hosts of the plan. */
type Question = {
  plan: PlanRow;
  step: TakeOut;
  hosts: readonly string[];
  /** When the last job of the plan ended, ms: a list from before it is too old. */
  slurmUntil: number | null;
};

export type NodeReader = {
  /** Why the plan cannot go on for now, whatever its nodes: a pack it needs is not there. */
  missing(plan: PlanRow): Promise<Silent | null>;
  read(question: Question): Promise<Nodes | Silent>;
};

/** Reads the nodes for the plans of one tick, which share the lists of the packs. */
export function createNodeReader({ packs, pack, slurmSeen, now }: Deps): NodeReader {
  const readAt = now();
  const lists = new Map<PlanPack, Promise<Answer<unknown>>>();
  const listOf = (name: PlanPack) => {
    const list = lists.get(name) ?? packs.get<unknown>(name, 'api/hosts');
    lists.set(name, list);
    return list;
  };

  let goneSlurm: Promise<Silent | null> | undefined;
  /** Why Slurm's pack, which is not found, is not one that the site does without; null when it is. */
  async function readGoneSlurm(): Promise<Silent | null> {
    const seen = await slurmSeen();
    // A time far ahead is from before a clock was set back.
    if (seen === null || Math.abs(readAt - seen) >= SLURM_GONE_MS) return null;
    return {
      pack: 'slurm',
      silent:
        `Slurm's pack is not found, though it answered on ${minute(seen)} UTC: put it back, ` +
        `or wait until ${minute(seen + SLURM_GONE_MS)} UTC if the site no longer has Slurm`,
    };
  }

  /**
   * Whether the site has the pack, for this plan. One that the plan needs, and that Apache says is
   * not there, only does not answer. Nor does Slurm's, for a while after its last answer: the drain
   * would find no node to drain, and the maintenance would start without it. That is for a step still
   * to open: one under way, and what comes after it, need Slurm for what the plan drained.
   */
  async function presenceFor(plan: PlanRow, name: PlanPack): Promise<'there' | 'absent' | Silent> {
    const presence = pack(name);
    // The account may be why it has never answered.
    if (presence === 'unknown') return silentOf(name, packs.fault() ?? '');
    if (presence === 'there') return presence;
    if (needs(plan, name)) return silentOf(name);
    if (name !== 'slurm' || plan.state !== 'scheduled' || plan.step !== null) return presence;
    return (await (goneSlurm ??= readGoneSlurm())) ?? presence;
  }

  async function readSlurm({
    step,
    hosts,
    slurmUntil,
  }: Question): Promise<
    (Pick<Nodes, 'jobs' | 'slurmAsOf'> & { drains: Map<string, string | null> }) | Silent
  > {
    const answer = await listOf('slurm');
    if ('silent' in answer) return silentOf('slurm', answer.silent);
    const list = answer.status === 200 ? slurmListOf(answer.body) : '';
    if (typeof list === 'string' || !list.hosts.every(({ slurm_state: state }) => isText(state))) {
      return silentOf('slurm');
    }
    // After the list: a job that ended since then shows here.
    const jobs = await (step === 'drain' ? readJobsForDrain(packs) : readJobs(packs));
    if ('silent' in jobs) return jobs;
    const slurmAsOf = list.as_of * 1000;
    // A drain writes its reason over the one of a person, who may have drained a node since: it needs
    // a recent list. A start can do with an old one while a job runs.
    const isHeld = step === 'start' && jobs.listed.some(({ state }) => state === 'running');
    if (!isHeld && isStale(slurmAsOf, list.refresh, now())) return silentOf('slurm');
    // What was read before the end of a job says nothing of its nodes, whoever asked for it. One
    // whose set BBUI cannot read is left aside, or no read would do until it leaves the list.
    const ends = jobs.listed
      .filter(({ nodes }) => nodes !== null && hosts.some((host) => nodes.has(host)))
      .map(({ ended }) => (ended ?? 0) * 1000);
    if (slurmAsOf <= Math.max(slurmUntil ?? 0, ...ends)) return silentOf('slurm');
    const drains = new Map(
      list.hosts.map(({ host, slurm_state: state, reason }) => [
        host,
        // With no reason, it is drained all the same.
        slurmOf(state) === 'drain' ? (reason ?? '') : null,
      ])
    );
    return { drains, jobs, slurmAsOf };
  }

  async function readSupervision({
    hosts,
  }: Question): Promise<
    { maintenances: Map<string, PlanNode['maintenance']>; unanswered: Map<string, string> } | Silent
  > {
    const answer = await listOf('supervision');
    const list = maintenancesOf(answer);
    if (list === null) {
      return silentOf('supervision', 'silent' in answer ? answer.silent : '');
    }
    const maintenances = new Map<string, PlanNode['maintenance']>();
    const unanswered = new Map<string, string>();
    // The list does not say whose they are.
    const inMaintenance = hosts.filter((host) => list.get(host) === true);
    let down: string | null = null;
    for (const group of groupsOf(inMaintenance, AT_ONCE)) {
      // One group with no answer is enough: the pack is down.
      if (down !== null) {
        for (const host of group) unanswered.set(host, down);
        continue;
      }
      const said = await Promise.all(group.map((host) => readMaintenance(packs, host)));
      group.forEach((host, i) => {
        const one = said[i]!;
        if (one !== null && 'silent' in one) unanswered.set(host, one.silent);
        else maintenances.set(host, one);
      });
      if (group.every((host) => unanswered.has(host))) down = unanswered.get(group[0]!)!;
    }
    return { maintenances, unanswered };
  }

  return {
    async missing(plan) {
      for (const name of ['slurm', 'supervision'] as const) {
        const presence = await presenceFor(plan, name);
        if (typeof presence !== 'string') return presence;
      }
      return null;
    },
    async read(question) {
      const { plan } = question;
      const missing = await this.missing(plan);
      if (missing !== null) return missing;
      const [slurm, supervision] = await Promise.all([
        pack('slurm') === 'absent'
          ? { drains: new Map<string, null>(), jobs: { listed: [], since: null }, slurmAsOf: 0 }
          : readSlurm(question),
        pack('supervision') === 'absent'
          ? { maintenances: new Map<string, never>(), unanswered: new Map<string, string>() }
          : readSupervision(question),
      ]);
      if ('silent' in slurm) return slurm;
      if ('silent' in supervision) return supervision;
      const { drains, jobs, slurmAsOf } = slurm;
      return {
        nodeOf: (host) => ({
          maintenance: supervision.maintenances.get(host) ?? null,
          drain: drains.get(host) ?? null,
          // Nothing here has read its checks.
          passes: false,
        }),
        isSlurm: (host) => drains.has(host),
        unanswered: supervision.unanswered,
        jobs,
        slurmAsOf,
        readAt,
      };
    },
  };
}
