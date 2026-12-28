import { fold } from '../../../src/data/nodeset';
import { drainReasonMax, validateReason } from '../../../src/data/validate';
import { drain, resume } from '../../../src/sim/slurm-actions';
import { packJobs } from '../../../src/sim/serialize/jobs';
import { slurmHosts, slurmSummary } from '../../../src/sim/serialize/slurm';
import { readHosts, type NodesetWords } from './nodeset';
import type { Ctx, Reply, Route } from './router';
import { jobList, jobOf, startsJob, writeBody } from './writes';

// The routes of bluebanquise-slurm-api, under /webui/slurm/: the summary, the nodes, the jobs, and
// the drain and resume of nodes, each one a job to follow.

const ok = (body: unknown): Reply => ({ status: 200, body });

/** The hosts of the body, among the Slurm nodes of the world, or the 400. */
function nodesOf({ world }: Ctx, body: Record<string, unknown>) {
  const nodes = world.hosts.filter((h) => h.slurm !== null).map((h) => h.inv.name);
  const words: NodesetWords = {
    noun: 'node',
    known: `Slurm has ${nodes.length}`,
    unknown: 'not Slurm nodes',
  };
  return readHosts(body, nodes, words);
}

function drainRoute(ctx: Ctx): Reply {
  const parsed = writeBody(ctx.body);
  if ('error' in parsed) return parsed.error;
  const read = nodesOf(ctx, parsed.body);
  if ('error' in read) return { status: 400, body: { error: read.error } };
  const reason = typeof parsed.body.reason === 'string' ? parsed.body.reason.trim() : '';
  const max = drainReasonMax(ctx.user.name);
  if (validateReason(reason, max, { noLeadingDash: true }) !== null) {
    const error = `A reason is needed: one line of text, at most ${max} characters, not starting with "-"`;
    return { status: 400, body: { error } };
  }
  const message = `drain requested on ${fold(read.hosts)}`;
  const start = () => drain(ctx.world, read.hosts, reason, ctx.user.name);
  return startsJob(ctx.world, 'slurm', read.hosts, start, message);
}

function resumeRoute(ctx: Ctx): Reply {
  const parsed = writeBody(ctx.body);
  if ('error' in parsed) return parsed.error;
  const read = nodesOf(ctx, parsed.body);
  if ('error' in read) return { status: 400, body: { error: read.error } };
  const message = `resume requested on ${fold(read.hosts)}`;
  const start = () => resume(ctx.world, read.hosts, ctx.user.name);
  return startsJob(ctx.world, 'slurm', read.hosts, start, message);
}

export const SLURM_ROUTES: readonly Route[] = [
  {
    method: 'GET',
    path: 'api/summary',
    level: 'viewer',
    run: ({ world }) => ok(slurmSummary(world, world.now)),
  },
  {
    method: 'GET',
    path: 'api/hosts',
    level: 'operator',
    run: ({ world }) => ok(slurmHosts(world)),
  },
  {
    method: 'GET',
    path: 'api/jobs',
    level: 'operator',
    run: ({ world, query }) => ok(jobList(packJobs(world, true).slurm, query.get('host'))),
  },
  {
    method: 'GET',
    path: 'api/jobs/:job',
    level: 'operator',
    run: ({ world, params }) => jobOf(packJobs(world, true).slurm, params.job),
  },
  { method: 'POST', path: 'api/drain', level: 'operator', run: drainRoute },
  { method: 'POST', path: 'api/resume', level: 'operator', run: resumeRoute },
];
