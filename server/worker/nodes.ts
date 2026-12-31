// What the packs say of the nodes of a plan, for the worker to act on.
import { expand, NodesetError } from '../../src/data/nodeset';
import {
  downOf,
  isRefused,
  slurmNodeOf,
  type SlurmChanges,
} from '../../src/data/normalize/slurmNodes';
import { isInvalid, isRebooting } from '../../src/data/normalize/summaries';
import { isStale } from '../../src/data/rules';
import type { PackJob, SupervisionHosts } from '../../src/data/wire';
import { minute } from '../../src/store/entries';
import { inPlanMaintenance, type PlanNode } from '../../src/store/plans';
import type { PlanRow, StepName } from '../db/repository';
import { isHostList, slurmListOf } from '../store/inventory';
import type { Answer, PackClient } from './packs';
import type { PlanPack, Presence } from './reads';
import { silentOf, type Silent } from './silent';
import { maintenanceOf, passOf, readHost, readPasses, type Pass } from './supervision';
import { isTakeOut } from './under';
import { wordsOf } from './words';

/** How many hosts Supervision is asked for at once, one a call. */
export const AT_ONCE = 8;
/** How many hosts say whether Supervision answers, when it does not for those of a question. */
const WITNESSES = 3;
/** The most jobs that Slurm's pack lists: with fewer, it has listed them all. */
const MAX_JOBS = 50;
/**
 * How long Slurm's pack counts as there after its last answer, though it is not found, ms: time to put
 * it back, a week-end included. The site does without it from then on.
 */
const SLURM_GONE_MS = 7 * 86_400_000;

/** A job of Slurm's pack, and the nodes of its set: null for a set that BBUI cannot read. */
export type SlurmJob = PackJob & { nodes: ReadonlySet<string> | null };

/**
 * The jobs of Slurm's pack, newest first. `since`: when the oldest of them started, ms, when there
 * may be older ones that the pack did not list; null when it listed them all.
 */
export type Jobs = { listed: readonly SlurmJob[]; since: number | null };

/**
 * What the packs say now of the plan's hosts. `unanswered`: those in a maintenance, when Supervision
 * did not say whose, or whether the checks of one that is judged pass, and why.
 */
export type Nodes = {
  /** Its `passes` is false for a host that is not judged. */
  nodeOf(host: string): PlanNode;
  /** The last pass of a host in maintenance, null for none. */
  passOf(host: string): Pass | null;
  isSlurm(host: string): boolean;
  /** Whether Supervision has the host. True on a site without Supervision. */
  isSupervised(host: string): boolean;
  unanswered: ReadonlyMap<string, string>;
  /** Those in a maintenance that nobody was asked about: the time of the question was over. */
  unread: ReadonlySet<string>;
  /** Whether Supervision did not answer for any other host either. */
  isDown: boolean;
  jobs: Jobs;
  /** When the pack last read Slurm, ms, on its own clock. */
  slurmAsOf: number;
  /** When BBUI asked, ms: the packs say nothing of what was done after it. */
  readAt: number;
};

/** `items` in groups of `size`, in their order. */
export function groupsOf<T>(items: readonly T[], size: number): T[][] {
  const groups: T[][] = [];
  for (let from = 0; from < items.length; from += size) {
    groups.push(items.slice(from, from + size));
  }
  return groups;
}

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
async function readJobs(packs: Pick<PackClient, 'get'>, host?: string): Promise<Jobs | Silent> {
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
 * The same, to change a node in Slurm. While a job runs on a set that BBUI cannot read, any node may
 * be in it: nothing can be said of them.
 */
export async function readJobsToAct(
  packs: Pick<PackClient, 'get'>,
  host?: string
): Promise<Jobs | Silent> {
  const jobs = await readJobs(packs, host);
  if ('silent' in jobs) return jobs;
  const unread = jobs.listed.find(({ state, nodes }) => state === 'running' && nodes === null);
  if (unread === undefined) return jobs;
  const job = wordsOf(String(unread.job));
  const silent = `BBUI cannot read the node set of job ${job}, which Slurm's pack still runs`;
  return { pack: 'slurm', silent };
}

/** By host, whether it is in maintenance. */
function maintenancesOf(answer: Answer<unknown>): ReadonlyMap<string, boolean> | Silent {
  if ('silent' in answer) return silentOf('supervision', answer.silent);
  if (answer.status !== 200 || !isHostList(answer.body)) return silentOf('supervision');
  const { hosts } = answer.body as unknown as SupervisionHosts;
  const isKnown = hosts.every(({ maintenance }) => typeof maintenance === 'boolean');
  if (!isKnown) return silentOf('supervision');
  return new Map(hosts.map(({ host, maintenance }) => [host, maintenance]));
}

/** What the jobs of the pack did is not asked for: only the time of a drain needs it. */
const NO_JOBS: SlurmChanges = new Map();

/** What Slurm's pack lists. */
type SlurmList = Pick<SlurmSays, 'slurmAsOf' | 'nodes'> & {
  /** Every how many seconds it reads Slurm. */
  refresh: number;
};

function slurmListIn(answer: Answer<unknown>): SlurmList | Silent {
  if ('silent' in answer) return silentOf('slurm', answer.silent);
  const list = answer.status === 200 ? slurmListOf(answer.body) : '';
  if (typeof list === 'string' || !list.hosts.every(({ slurm_state: state }) => isText(state))) {
    return silentOf('slurm');
  }
  const { hosts, refresh } = list;
  const nodes = new Map(
    hosts.map(({ host, slurm_state: text, reason: listed }) => {
      // With no reason, a node is drained all the same.
      const reason = listed ?? '';
      const node = slurmNodeOf(
        host,
        { text, as_of: list.as_of },
        { reason, reasonAt: null },
        NO_JOBS
      );
      const drain = node.slurm === 'drain' ? reason : null;
      const reboot = isRebooting(text) ? reason : null;
      const refused = isRefused(text, reason);
      // A node that Slurm refuses is not a silent one, though its reason can be empty.
      const down = isInvalid(text) ? 'other' : downOf(node);
      return [host, { drain, reboot, down, refused, reason: node.slurmReason }];
    })
  );
  return { slurmAsOf: list.as_of * 1000, refresh, nodes };
}

/** Whether the plan gives its nodes back: its drain or its start, still open, closes first. */
const isReturning = ({ returning, step }: PlanRow) =>
  returning && (step === null || !isTakeOut(step.name));

/**
 * Whether the plan needs the pack. For a return, when it has nodes there. Before it, Supervision for
 * a maintenance; Slurm for a Drain only plan, which had a node there when it was made, and for one
 * that has drained nodes, or asked for it.
 */
function needs(plan: PlanRow, pack: PlanPack): boolean {
  const { kind, drained, maintained, step } = plan;
  if (isReturning(plan)) return (pack === 'slurm' ? drained : maintained).length > 0;
  return pack === 'slurm'
    ? kind === 'drain' || drained.length > 0 || step?.name === 'drain'
    : kind !== 'drain';
}

/** Whether the plan can do without what Slurm says: it returns, and has nothing to resume. */
const doesWithoutSlurm = (plan: PlanRow) => isReturning(plan) && !needs(plan, 'slurm');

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
  step: StepName;
  hosts: readonly string[];
  /** Those whose last pass says whether they come back: what it says is read too. */
  judged?: ReadonlySet<string>;
  /** When the last job of the plan ended, ms: a list from before it is too old. */
  slurmUntil: number | null;
  /** When to stop asking who holds the hosts, ms: a few are read even so. Never when not given. */
  until?: number;
};

export type NodeReader = {
  /**
   * Why a return, or a step that is open, can wait for Slurm no more: the site has none any more.
   * null while it has one, and when the plan has no node there.
   */
  slurmGone(plan: PlanRow): Promise<string | null>;
  /** Why the plan cannot go on for now, whatever its nodes: a pack it needs is not there. */
  missing(plan: PlanRow): Promise<Silent | null>;
  read(question: Question): Promise<Nodes | Silent>;
};

type SlurmSays = Pick<Nodes, 'jobs' | 'slurmAsOf'> & {
  /** What it says of its nodes, by host. */
  nodes: ReadonlyMap<
    string,
    Pick<PlanNode, 'drain' | 'reboot' | 'down' | 'refused'> & {
      /** Why it holds the node out, without what it adds to the reason. Empty when it does not. */
      reason: string;
    }
  >;
  /** The `reason` of the host, empty for one that is not in Slurm, null when Slurm did not say. */
  reasonOf(host: string): string | null;
};
type HostSays = Pick<PlanNode, 'maintenance' | 'passes'> & { pass: Pass | null };
type SupervisionSays = {
  said: ReadonlyMap<string, HostSays>;
  unanswered: ReadonlyMap<string, string>;
  unread: ReadonlySet<string>;
  isDown: boolean;
  has(host: string): boolean;
};

/** What a pack that the site does without says of the nodes. */
const NO_SLURM: SlurmSays = {
  nodes: new Map(),
  jobs: { listed: [], since: null },
  slurmAsOf: 0,
  reasonOf: () => '',
};
/** The same for a Slurm that does not answer, when the plan can do without it. */
const SILENT_SLURM: SlurmSays = { ...NO_SLURM, reasonOf: () => null };
const NO_SUPERVISION: SupervisionSays = {
  said: new Map(),
  unanswered: new Map(),
  unread: new Set(),
  isDown: false,
  has: () => true,
};

/** Reads the nodes for the plans of one tick, which share the lists of the packs. */
export function createNodeReader({ packs, pack, slurmSeen, now }: Deps): NodeReader {
  const readAt = now();
  // Kept as they are read, by host: a step that changes thousands of nodes reads a few at a time.
  let slurmList: Promise<SlurmList | Silent> | undefined;
  const listSlurm = async () => slurmListIn(await packs.get<unknown>('slurm', 'api/hosts'));
  let supervisionList: ReturnType<typeof listSupervision> | undefined;
  const listSupervision = async () =>
    maintenancesOf(await packs.get<unknown>('supervision', 'api/hosts'));

  let lastSeen: Promise<number | null> | undefined;
  /**
   * When Slurm's pack last answered a server, this one or another, null when it never has. `isGone`:
   * long enough ago for a site that has no Slurm any more.
   */
  async function readLastSlurm(): Promise<{ seen: number; isGone: boolean } | null> {
    const seen = await (lastSeen ??= slurmSeen());
    // A time far ahead is from before a clock was set back.
    return seen === null ? null : { seen, isGone: Math.abs(readAt - seen) >= SLURM_GONE_MS };
  }

  const notFound = (seen: number): Silent => ({
    pack: 'slurm',
    silent:
      `Slurm's pack is not found, though it answered on ${minute(seen)} UTC: put it back, ` +
      `or wait until ${minute(seen + SLURM_GONE_MS)} UTC if the site no longer has Slurm`,
  });

  async function slurmGone(plan: PlanRow): Promise<string | null> {
    const isUnderWay = plan.returning || plan.step !== null;
    if (!isUnderWay || pack('slurm') !== 'absent' || !needs(plan, 'slurm')) return null;
    const last = await readLastSlurm();
    if (last?.isGone !== true) return null;
    return `Slurm's pack is not found and last answered on ${minute(last.seen)} UTC`;
  }

  /**
   * Whether the site has the pack, for this plan. One that the plan needs, and that Apache says is
   * not there, only does not answer. Nor does Slurm's, for a while after its last answer: the drain
   * would find no node to drain, and the maintenance would start without it. That is for a step still
   * to open: one under way, and what comes after it, need Slurm for what the plan drained. Both do
   * without Slurm once it is gone for good, or the plan would hold its nodes for ever: a start that is
   * open then goes on, and puts in maintenance the nodes that are left.
   */
  async function presenceFor(plan: PlanRow, name: PlanPack): Promise<'there' | 'absent' | Silent> {
    const presence = pack(name);
    if (presence === 'unknown') {
      // The account may be why it has never answered.
      const fault = packs.fault();
      if (fault !== null) return silentOf(name, fault.why);
      const last = name === 'slurm' ? await readLastSlurm() : null;
      return last !== null && !last.isGone
        ? silentOf(name)
        : { ...silentOf(name), isUnproven: true };
    }
    if (presence === 'there') return presence;
    if (needs(plan, name)) {
      const isGone = name === 'slurm' && (await slurmGone(plan)) !== null;
      return isGone ? presence : silentOf(name);
    }
    if (name !== 'slurm' || plan.state !== 'scheduled' || plan.step !== null) return presence;
    const last = await readLastSlurm();
    return last === null || last.isGone ? presence : notFound(last.seen);
  }

  async function readSlurm({ step, hosts, slurmUntil }: Question): Promise<SlurmSays | Silent> {
    // The calls of the other steps and plans take time, and a person may have drained a node since,
    // with a command that leaves no job in the pack: a drain or a resume needs what it says now.
    const isToAct = step === 'drain' || step === 'resume';
    const list = await (isToAct ? listSlurm() : (slurmList ??= listSlurm()));
    if ('silent' in list) return list;
    const { slurmAsOf, refresh, nodes } = list;
    // After the list: a job that ended since then shows here.
    const jobs = await (isToAct ? readJobsToAct(packs) : readJobs(packs));
    if ('silent' in jobs) return jobs;
    // A person may have drained a node since: a drain would write its reason over theirs, and a resume
    // would undo it. They need a recent list. The others can do with an old one while a job runs.
    const isHeld = !isToAct && jobs.listed.some(({ state }) => state === 'running');
    if (!isHeld && isStale(slurmAsOf, refresh, now())) return silentOf('slurm');
    // What was read before the end of a job says nothing of its nodes, whoever asked for it. One
    // whose set BBUI cannot read is left aside, or no read would do until it leaves the list.
    const ends = jobs.listed
      .filter(({ nodes }) => nodes !== null && hosts.some((host) => nodes.has(host)))
      .map(({ ended }) => (ended ?? 0) * 1000);
    if (slurmAsOf <= Math.max(slurmUntil ?? 0, ...ends)) return silentOf('slurm');
    const reasonOf = (host: string) => nodes.get(host)?.reason ?? '';
    return { nodes, jobs, slurmAsOf, reasonOf };
  }

  /** What Supervision says of a host in maintenance, null for one that has left it since the list. */
  async function readOne(
    { plan, judged }: Question,
    host: string,
    reasonOf: SlurmSays['reasonOf'],
    drained: ReadonlySet<string>
  ): Promise<HostSays | null | Silent> {
    const detail = await readHost(packs, host);
    if (detail === null || 'silent' in detail) return detail;
    const maintenance = maintenanceOf(detail);
    const pass = passOf(detail);
    const isJudged = judged?.has(host) && inPlanMaintenance({ maintenance }, plan);
    if (!isJudged) return { maintenance, pass, passes: false };
    const passes = await readPasses(packs, host, detail, {
      slurmReason: reasonOf(host),
      drainedAt: drained.has(host) ? plan.drainAt : null,
      now: now(),
    });
    return typeof passes === 'boolean' ? { maintenance, pass, passes } : passes;
  }

  async function readSupervision(
    question: Question,
    reasonOf: SlurmSays['reasonOf']
  ): Promise<SupervisionSays | Silent> {
    // Ending the maintenance of the others takes time, and a person may have put a node in one since
    // the list of this tick: a resume would give Slurm a node that somebody works on.
    const list = await (question.step === 'resume'
      ? listSupervision()
      : (supervisionList ??= listSupervision()));
    if ('silent' in list) return list;
    const said = new Map<string, HostSays>();
    const unanswered = new Map<string, string>();
    const unread = new Set<string>();
    const gone = new Set<string>();
    const drained = new Set(question.plan.drained);
    const { until = Infinity } = question;
    /**
     * Whether the pack answers for a host that has not been silent. A few are asked, far apart in the
     * list: one of them may have the same trouble.
     */
    const answersForAnother = async (): Promise<boolean> => {
      const others = [...list.keys()].filter((host) => !unanswered.has(host));
      const gap = others.length / WITNESSES;
      const asked = others.filter((_, i) => i % gap < 1);
      const details = await Promise.all(asked.map((host) => readHost(packs, host)));
      return details.some((detail) => detail === null || !('silent' in detail));
    };
    // The list does not say whose they are.
    const inMaintenance = question.hosts.filter((host) => list.get(host) === true);
    let down: string | null = null;
    for (const group of groupsOf(inMaintenance, AT_ONCE)) {
      if (down !== null) {
        for (const host of group) unanswered.set(host, down);
        continue;
      }
      if (now() >= until && group[0] !== inMaintenance[0]) {
        for (const host of group) unread.add(host);
        continue;
      }
      const answers = await Promise.all(
        group.map((host) => readOne(question, host, reasonOf, drained))
      );
      group.forEach((host, i) => {
        const one = answers[i]!;
        if (one === null) gone.add(host);
        else if ('silent' in one) unanswered.set(host, one.silent);
        else said.set(host, one);
      });
      // The pack may be down: other hosts tell, and those of the next groups are not asked then.
      const isMute = group.every((host) => unanswered.has(host));
      if (isMute && !(await answersForAnother())) down = unanswered.get(group[0]!)!;
    }
    const has = (host: string) => list.has(host) && !gone.has(host);
    return { said, unanswered, unread, isDown: down !== null, has };
  }

  /** What Slurm says for this question. */
  async function askSlurm(question: Question): Promise<SlurmSays | Silent> {
    const { plan } = question;
    const presence = pack('slurm');
    if (presence === 'absent') return NO_SLURM;
    const said = presence === 'there' ? await readSlurm(question) : silentOf('slurm');
    return 'silent' in said && doesWithoutSlurm(plan) ? SILENT_SLURM : said;
  }

  return {
    slurmGone,
    async missing(plan) {
      for (const name of ['slurm', 'supervision'] as const) {
        if (name === 'slurm' && doesWithoutSlurm(plan)) continue;
        const presence = await presenceFor(plan, name);
        if (typeof presence !== 'string') return presence;
      }
      return null;
    },
    async read(question) {
      const { plan } = question;
      const missing = await this.missing(plan);
      if (missing !== null) return missing;
      const slurm = await askSlurm(question);
      if ('silent' in slurm) return slurm;
      const { nodes, jobs, slurmAsOf, reasonOf } = slurm;
      const supervision =
        pack('supervision') === 'absent'
          ? NO_SUPERVISION
          : await readSupervision(question, reasonOf);
      if ('silent' in supervision) return supervision;
      const { said, unanswered, unread, isDown, has } = supervision;
      return {
        nodeOf: (host) => ({
          maintenance: said.get(host)?.maintenance ?? null,
          drain: nodes.get(host)?.drain ?? null,
          reboot: nodes.get(host)?.reboot ?? null,
          down: nodes.get(host)?.down ?? null,
          refused: nodes.get(host)?.refused ?? false,
          passes: said.get(host)?.passes ?? false,
        }),
        passOf: (host) => said.get(host)?.pass ?? null,
        isSlurm: (host) => nodes.has(host),
        isSupervised: has,
        unanswered,
        unread,
        isDown,
        jobs,
        slurmAsOf,
        readAt,
      };
    },
  };
}
