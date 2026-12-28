// Slurm: the same situations on the real pack and on the lab, and the requests sent in each.
// The two sides hold different hosts. Situations run in this order, on each side.
import { EXPORTER, until, WEBUI, type Client, type Step } from '../client.ts';
import { clearFaults, setController, setFault, startSlurm } from '../nodes.ts';
import { SupervisionClient } from '../supervision.ts';
import { power, reset } from '../world.ts';
import type { Case, Situation } from './situation.ts';
import { freed, get, given, JOBS, occupy, ofHost, SUMMARY, to, type Hosts } from './steps.ts';
import { cleanNodes as cleanProbes, EXT4 } from './supervision.ts';

const NODES = ['c001', 'c002', 'g001'];
/** The real worker reads Slurm every 3 s, and 5 s after the read that follows a job. */
const STATE_MS = 40_000;

const own: Hosts = (host) => host;
/** Of the case's host unless `hosts` says otherwise. An accepted one is followed to its end. */
const drain = (reason: unknown, hosts = own, status = 202): Step =>
  to('POST', '/api/drain', status, {
    jsonOf: (host) => ({ hosts: hosts(host), reason }),
    ...(status === 202 && { follow: true }),
  });
const resume = (hosts = own, status = 202): Step =>
  to('POST', '/api/resume', status, {
    jsonOf: (host) => ({ hosts: hosts(host) }),
    ...(status === 202 && { follow: true }),
  });

/** Leaves out the other hosts of the list: the lab has 448. */
const onlyOwnEntry = (body: unknown, host: string): unknown => {
  const { hosts, ...rest } = body as { hosts: { host: string }[] };
  return { ...rest, hosts: hosts.filter((entry) => entry.host === host) };
};

const HOSTS = get('/api/hosts', 200, { keep: onlyOwnEntry });

/** The four answers about the host. `before` runs before the first one. */
const reads = (before?: Case<Client>['before']): Case<Client>[] => [
  { name: 'summary', step: SUMMARY, listed: true, ...(before && { before }) },
  { name: 'hosts', step: HOSTS, listed: true },
  // The next two are the real pack's only.
  { name: 'host', step: get(ofHost(), 200) },
  { name: 'host-summary', step: get(ofHost('/summary'), 200) },
];

/** What the summary says of each host, and of the cluster. */
interface Summary {
  hosts: Record<string, { text: string }>;
  cluster: { text: string };
}
const summary = async (c: Client): Promise<Summary> => (await c.get('', SUMMARY)) as Summary;

/** The state that the summary gives a host, as sinfo writes it: the first word of its text. */
const stateOf = async (c: Client, host: string): Promise<string | undefined> =>
  /^[^ :]+/.exec((await summary(c)).hosts[host]?.text ?? '')?.[0];

/** Waits until the summary gives the host this state. */
const says = (c: Client, host: string, state: string): Promise<void> =>
  until(
    `the summary to say "${state}" of ${host}`,
    async () => (await stateOf(c, host)) === state,
    STATE_MS
  );

/** For `prepare`: a write followed to its end, which may be a failure. Records nothing. */
async function send(c: Client, host: string, step: Step): Promise<void> {
  const { job } = (await c.get(host, step)) as { job: string };
  await c.end(host, job);
}

/** Neither the nodes nor the controller has a fault. */
function clearAll(): void {
  NODES.forEach((host) => clearFaults(host));
  setController(null);
}

/** The three real nodes with no fault and in production, once the summary says `idle` of each. */
async function cleanNodes(c: Client): Promise<void> {
  clearAll();
  for (const host of NODES) {
    await until(
      `the worker to read ${host}`,
      async () => (await stateOf(c, host)) !== undefined,
      STATE_MS
    );
    // A node that was down stays down without its fault.
    if (/^(drain|down)/.test((await stateOf(c, host))!)) await send(c, host, resume());
    await says(c, host, 'idle');
  }
}

async function drainThenResume(c: Client): Promise<void> {
  await send(c, 'c002', drain('why'));
  await send(c, 'c002', resume());
}

/** The real Supervision, whose probe drains the node of `on-fail`. */
const supervision = (): SupervisionClient =>
  new SupervisionClient('real', `${WEBUI.real}/supervision`, EXPORTER.real);

/** Holds c001 with a drain of `hosts`. */
const hold = (c: Client, hosts: string): Promise<void> =>
  occupy(
    c,
    drain('held', () => hosts),
    'Running'
  );

/** Waits for the end of a read of Slurm: the next one is 3 s away. */
async function nextRead(c: Client): Promise<void> {
  const readAt = async () => ((await c.get('', HOSTS)) as { as_of: number }).as_of;
  const last = await readAt();
  await until('the worker to read Slurm', async () => (await readAt()) !== last, STATE_MS);
}

export const SITUATIONS: Situation<Client>[] = [
  {
    name: 'never',
    // The worker has not started. The other packs may have left faults: they run first.
    real: { host: 'c001', prepare: async () => clearAll() },
    lab: { host: 'c001', prepare: reset },
    cases: [
      { name: 'summary', step: SUMMARY },
      { name: 'hosts', step: HOSTS },
      { name: 'host', step: get(ofHost(), 404) },
      { name: 'host-summary', step: get(ofHost('/summary'), 404) },
    ],
  },
  {
    name: 'healthy',
    real: {
      host: 'c001',
      prepare: async (c) => {
        startSlurm();
        await cleanNodes(c);
      },
    },
    lab: { host: 'c001', prepare: reset },
    cases: reads(),
  },
  {
    name: 'protocol',
    real: { host: 'c001', prepare: cleanNodes },
    lab: { host: 'c001', prepare: reset },
    cases: [
      { name: 'summary-no-login', step: get('/api/summary', 401, { user: null }) },
      { name: 'summary-wrong-password', step: get('/api/summary', 401, { password: 'x' }) },
      { name: 'hosts-viewer', step: get('/api/hosts', 403, { user: 'akim' }) },
      { name: 'host-viewer', step: get(ofHost(), 403, { user: 'akim' }) },
      { name: 'host-summary-viewer', step: get(ofHost('/summary'), 403, { user: 'akim' }) },
      { name: 'jobs-viewer', step: get('/api/jobs', 403, { user: 'akim' }) },
      { name: 'job-viewer', step: get('/api/jobs/nope', 403, { user: 'akim' }) },
      { name: 'drain-viewer', step: to('POST', '/api/drain', 403, { user: 'akim', json: {} }) },
      { name: 'resume-viewer', step: to('POST', '/api/resume', 403, { user: 'akim', json: {} }) },
      { name: 'drain-form', step: to('POST', '/api/drain', 415, { form: 'a=b' }) },
      { name: 'path-unknown', step: get('/api/nope', 404) },
      { name: 'path-unknown-write', step: to('POST', '/api/nope', 404, { json: {} }) },
      { name: 'host-unknown', step: get('/api/hosts/nope', 404) },
      { name: 'jobs-unknown', step: get('/api/jobs?host=nope', 200) },
      { name: 'job-unknown', step: get('/api/jobs/nope', 404) },
      {
        name: 'job-unknown-uuid',
        step: get('/api/jobs/00000000-0000-4000-8000-000000000000', 404),
      },
      { name: 'summary-post', step: to('POST', '/api/summary', 405, { json: {} }) },
      { name: 'hosts-post', step: to('POST', '/api/hosts', 405, { json: {} }) },
      { name: 'host-post', step: to('POST', ofHost(), 405, { json: {} }) },
      { name: 'host-summary-post', step: to('POST', ofHost('/summary'), 405, { json: {} }) },
      { name: 'jobs-post', step: to('POST', '/api/jobs', 405, { json: {} }) },
      { name: 'job-delete', step: to('DELETE', '/api/jobs/nope', 405, { json: {} }) },
      { name: 'drain-get', step: get('/api/drain', 405) },
      { name: 'resume-put', step: to('PUT', '/api/resume', 405, { json: {} }) },
      { name: 'summary-head', step: to('HEAD', '/api/summary', 200) },
      { name: 'summary-options', step: to('OPTIONS', '/api/summary', 200) },
      { name: 'root', step: get('/', 200) },
      { name: 'page', step: get((host) => `/hosts/${host}`, 200) },
      { name: 'css', step: get('/static/bluebanquise-webui.css', 200) },
      { name: 'no-slash', step: get('', 302) },
      ...Object.entries({ list: [], broken: '{' }).map(([name, json]) => ({
        name: `body-${name}`,
        step: to('POST', '/api/drain', 400, { json }),
      })),
      ...Object.entries({
        missing: undefined,
        blank: '  ',
        number: 3,
        long: 'c001,'.repeat(201),
        character: 'c001;rm',
        unknown: 'nope',
        backwards: 'c[005-002]',
        'too-many': 'c[1-99999999]',
        nested: 'c[[001]]',
        'open-bracket': 'c[001',
        'close-bracket': 'c001]',
        'empty-element': 'c001,',
      }).map(([name, hosts]) => ({
        name: `hosts-${name}`,
        step: to('POST', '/api/resume', 400, { json: { hosts } }),
      })),
      ...Object.entries({
        missing: undefined,
        blank: '  ',
        number: 3,
        dash: '-x',
        'two-lines': 'a\nb',
        tab: 'a\tb',
        separator: 'a\u2028b',
        // Slurm's 200 characters, less the 7 of `[jdoe] `, and one more.
        long: 'x'.repeat(194),
      }).map(([name, reason]) => ({
        name: `reason-${name}`,
        step: drain(reason, own, 400),
      })),
    ],
  },
  {
    name: 'order',
    real: { host: 'c001', prepare: cleanNodes },
    lab: { host: 'c001', prepare: reset },
    cases: [
      { name: 'two-prefixes', step: drain('why', () => 'g001,c001') },
      { name: 'one-prefix', step: drain('why', () => 'c002,c001') },
      { name: 'twice', step: drain('why', () => 'c001,c001') },
      { name: 'resume', step: resume(() => 'g001,c002,c001') },
    ],
  },
  {
    name: 'drain',
    real: { host: 'c002', prepare: cleanNodes },
    lab: { host: 'c002', prepare: reset },
    cases: [
      { name: 'drain', step: drain('  disk "swap" é — 50 % | done"  ') },
      ...reads({
        real: (c) => says(c, 'c002', 'drained'),
        lab: (c) => says(c, 'c002', 'drained'),
      }),
      { name: 'jobs', step: JOBS },
      {
        name: 'job-viewer',
        step: get(
          (_host, seen) => `/api/jobs/${(given(seen, 'drain/drain') as { job: string }).job}`,
          403,
          { user: 'akim' }
        ),
      },
      { name: 'again', step: drain('x'.repeat(193)) },
      { name: 'resume', step: resume() },
    ],
  },
  {
    name: 'resumed',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        await drainThenResume(c);
        // Until the next read, 5 s later.
        await says(c, 'c002', 'idle*');
      },
    },
    lab: {
      host: 'c002',
      prepare: async (c) => {
        await reset();
        await drainThenResume(c);
        await says(c, 'c002', 'idle*');
      },
    },
    cases: [
      ...reads(),
      {
        name: 'settled',
        before: {
          real: (c) => says(c, 'c002', 'idle'),
          lab: (c) => says(c, 'c002', 'idle'),
        },
        step: HOSTS,
        listed: true,
      },
      { name: 'resume-again', step: resume() },
      { name: 'resume-two', step: resume(() => 'c[001-002]') },
      { name: 'jobs', step: JOBS },
    ],
  },
  {
    name: 'draining',
    real: {
      host: 'g001',
      prepare: async (c) => {
        await cleanNodes(c);
        setFault('g001', 'slurm', 'job');
        await says(c, 'g001', 'mixed');
      },
    },
    // The world starts with a long job on it.
    lab: { host: 'g042', prepare: reset },
    cases: [
      { name: 'drain', step: drain('why') },
      ...reads({
        real: (c) => says(c, 'g001', 'draining'),
        lab: (c) => says(c, 'g042', 'draining'),
      }),
      { name: 'resume', step: resume() },
    ],
  },
  {
    name: 'down',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        // A job that starts clears the reason of the last drain: the node goes down without one.
        setFault('c002', 'slurm', 'job');
        await says(c, 'c002', 'mixed');
        clearFaults('c002');
        setFault('c002', 'slurm', 'down');
        await says(c, 'c002', 'down*');
      },
    },
    // The world starts with this one.
    lab: { host: 'c145', prepare: reset },
    cases: reads(),
  },
  {
    // A drained node that stops answering.
    name: 'lost',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        await send(c, 'c002', drain('why'));
        setFault('c002', 'slurm', 'down');
        await says(c, 'c002', 'drained*');
      },
    },
    lab: {
      host: 'c002',
      prepare: async (c) => {
        await reset();
        await send(c, 'c002', drain('why'));
        await power('c002', 'off');
        await says(c, 'c002', 'drained*');
      },
    },
    cases: reads(),
    after: { real: cleanNodes, lab: reset },
  },
  {
    name: 'on-fail',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await cleanNodes(c);
        const probes = supervision();
        // on_fail runs on a new error only, and Supervision's cases leave one on c001.
        await cleanProbes(probes);
        setFault('c001', 'dmesg', EXT4);
        await probes.probe('c001');
        await says(c, 'c001', 'drained');
      },
    },
    // The world starts with this one, drained by the same probe.
    lab: { host: 'c017', prepare: reset },
    cases: reads(),
    after: { real: () => cleanProbes(supervision()), lab: async () => {} },
  },
  {
    name: 'busy',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await cleanNodes(c);
        // A read that the controller holds would keep the worker from the job.
        await nextRead(c);
        setController('slow');
        await hold(c, 'c001,g001');
      },
    },
    lab: {
      host: 'c001',
      prepare: async (c) => {
        await reset();
        // 99 nodes, 160 ms each.
        await hold(c, 'c[001,003-100]');
      },
    },
    cases: [
      { name: 'jobs', step: JOBS },
      {
        name: 'job',
        step: get((_host, seen) => {
          const { jobs } = given(seen, 'busy/jobs') as { jobs: { job: string }[] };
          return `/api/jobs/${jobs[0].job}`;
        }, 200),
      },
      { name: 'drain', step: drain('why', own, 409) },
      { name: 'resume-two', step: resume(() => 'c[001-002]', 409) },
    ],
    after: {
      real: async (c) => {
        setController(null);
        await freed(c);
        // The summary still says `idle` for a moment: the next situation would leave c001 out.
        await says(c, 'c001', 'drained');
      },
      lab: freed,
    },
  },
  {
    name: 'ctld',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        setController('dead');
        await until(
          'the summary to say that Slurm is not read',
          async () => (await summary(c)).cluster.text.startsWith('Slurm not read'),
          STATE_MS
        );
      },
    },
    lab: { host: 'c002', prepare: reset },
    cases: [...reads(), { name: 'drain', step: drain('why') }, { name: 'jobs', step: JOBS }],
    after: { real: async () => setController(null), lab: async () => {} },
  },
];
