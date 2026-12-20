import type { PowerAction } from '../../../src/data/model';
import { fold } from '../../../src/data/nodeset';
import { power } from '../../../src/sim/operation';
import { consoleWire } from '../../../src/sim/serialize/console';
import { operationSummary } from '../../../src/sim/serialize/operation';
import { packJobs } from '../../../src/sim/serialize/jobs';
import type { Ctx, Reply, Route } from './router';
import { readHosts, type NodesetWords } from './nodeset';
import { jobList, jobOf, startsJob, writeBody } from './writes';

// The routes of bluebanquise-operation-api, under /webui/operation/: the summary, the console of a
// host, the jobs, and the power and boot actions, each one a job to follow.

const words = (known: number): NodesetWords => ({
  noun: 'host',
  known: `this pack knows ${known}`,
  unknown: 'not hosts of this pack (no BMC in the inventory)',
});

const POWER: readonly PowerAction[] = ['on', 'off', 'reset'];
const BOOT: readonly PowerAction[] = ['pxe', 'disk', 'bios'];

const ok = (body: unknown): Reply => ({ status: 200, body });
const isInteger = (text: string | null) => text !== null && /^-?\d+$/.test(text);

function consoleOf({ world, params, query }: Ctx): Reply {
  const { host } = params;
  const h = world.byName.get(host);
  if (h === undefined)
    return { status: 404, body: { error: `${host} has no BMC in the inventory` } };
  const current = consoleWire(h);
  const [offset, inode] = [query.get('offset'), query.get('inode')];
  if (offset === null && inode === null) return ok(current);
  if (!isInteger(offset) || !isInteger(inode)) {
    return { status: 400, body: { error: 'offset and inode must be numbers' } };
  }
  return Number(offset) === current.offset && Number(inode) === current.inode
    ? ok({ offset: current.offset, inode: current.inode, reset: false, text: '' })
    : ok(current);
}

/** Power or boot: `field` of the body is one of `allowed`, then the hosts, then the job. */
function action(
  field: 'action' | 'device',
  allowed: readonly PowerAction[],
  verb: string
): (ctx: Ctx) => Reply {
  return ({ world, user, body }) => {
    const parsed = writeBody(body);
    if ('error' in parsed) return parsed.error;
    const value = parsed.body[field];
    const choice = allowed.find((a) => a === value);
    if (choice === undefined) {
      return { status: 400, body: { error: `${field} must be one of: ${allowed.join(', ')}` } };
    }
    const read = readHosts(
      parsed.body,
      world.hosts.map((h) => h.inv.name),
      words(world.hosts.length)
    );
    if ('error' in read) return { status: 400, body: { error: read.error } };
    const start = () => power(world, read.hosts, choice, user.name);
    const message = `${verb} ${choice} requested on ${fold(read.hosts)}`;
    return startsJob(world, 'operation', read.hosts, start, message);
  };
}

export const OPERATION_ROUTES: readonly Route[] = [
  {
    method: 'GET',
    path: 'api/summary',
    level: 'viewer',
    run: ({ world }) => ok(operationSummary(world, world.now)),
  },
  { method: 'GET', path: 'api/hosts/:host/console', level: 'operator', run: consoleOf },
  {
    method: 'GET',
    path: 'api/jobs',
    level: 'operator',
    run: ({ world, query }) => ok(jobList(packJobs(world).operation, query.get('host'))),
  },
  {
    method: 'GET',
    path: 'api/jobs/:job',
    level: 'operator',
    run: ({ world, params }) => jobOf(packJobs(world).operation, params.job),
  },
  { method: 'POST', path: 'api/power', level: 'operator', run: action('action', POWER, 'power') },
  { method: 'POST', path: 'api/boot', level: 'operator', run: action('device', BOOT, 'boot') },
];
