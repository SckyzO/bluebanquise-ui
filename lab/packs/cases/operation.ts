// Operation: the same situations on the real pack and on the lab, and the requests sent in each.
// The two sides hold different hosts. Situations run in this order, on each side.
import { until, type Client, type Job, type Step } from '../client.ts';
import { addToConsole, clearFaults, openConsole, setFault, startWorker } from '../nodes.ts';
import type { Run, Seen } from '../seen.ts';
import { power as switchPower, reset } from '../world.ts';
import type { Case, Situation } from './situation.ts';

const NODES = ['c001', 'c002', 'g001'];
/**
 * The real worker reads the BMCs every 3 s. A `slow` one holds that read for about 20 s: 10 s for the
 * systems, then up to 10 s more for the root, which the report on the failure asks for (debug_bmc).
 */
const STATE_MS = 40_000;
const JOB_MS = 30_000;

type Path = Step['path'];
type Hosts = (host: string) => string;

const to = (
  method: string,
  path: string | Path,
  status: number,
  more: Partial<Step> = {}
): Step => ({
  method,
  path: typeof path === 'string' ? () => path : path,
  status,
  ...more,
});
const get = (path: string | Path, status: number, more: Partial<Step> = {}): Step =>
  to('GET', path, status, more);
/** A path under the case's host. */
const ofHost =
  (rest = ''): Path =>
  (host) =>
    `/api/hosts/${host}${rest}`;

/** Of the case's host unless `hosts` says otherwise. An accepted one is followed to its end. */
const action =
  (route: 'power' | 'boot', field: 'action' | 'device') =>
  (value: string, hosts: Hosts = (host) => host, status = 202): Step =>
    to('POST', `/api/${route}`, status, {
      jsonOf: (host) => ({ hosts: hosts(host), [field]: value }),
      ...(status === 202 && { follow: true }),
    });
const power = action('power', 'action');
const boot = action('boot', 'device');

/** The body of an answer that this side has given. */
const given = (seen: readonly Seen[], name: string): unknown =>
  seen.find((one) => one.case === name && one.part === 'answer')!.body;

const resetJob = (seen: readonly Seen[]): string =>
  (given(seen, 'power/reset') as { job: string }).job;

/** Leaves out the other hosts of a summary: the lab has 488. */
const onlyOwn = (body: unknown, host: string): unknown => {
  const { hosts, ...rest } = body as { hosts: Record<string, unknown> };
  return { ...rest, hosts: Object.hasOwn(hosts, host) ? { [host]: hosts[host] } : {} };
};

// What a viewer reads.
const SUMMARY = get('/api/summary', 200, { user: 'akim', keep: onlyOwn });
/** The jobs of the host, the newest first. */
const JOBS = get((host) => `/api/jobs?host=${host}`, 200, {
  keep: (body) => ({ jobs: (body as { jobs: Job[] }).jobs.slice(0, 1) }),
});

/** The four answers about the host. `before` runs before the first one. */
const reads = (consoleStatus = 200, before?: Case<Client>['before']): Case<Client>[] => [
  { name: 'summary', step: SUMMARY, listed: true, ...(before && { before }) },
  { name: 'console', step: get(ofHost('/console'), consoleStatus) },
  // The next two are the real pack's only.
  { name: 'host', step: get(ofHost(), 200) },
  { name: 'host-summary', step: get(ofHost('/summary'), 200) },
];

/** Waits until the summary says `text` of the host. */
const says = (c: Client, host: string, text: string): Promise<void> =>
  until(
    `the summary to say "${text}" of ${host}`,
    async () => {
      const { hosts } = (await c.get(host, SUMMARY)) as { hosts: Record<string, { text: string }> };
      return hosts[host].text === text;
    },
    STATE_MS
  );

const newestJob = async (c: Client, host: string): Promise<Job | undefined> =>
  ((await c.get(host, JOBS)) as { jobs: Job[] }).jobs[0];

const clearNodes = (): void => NODES.forEach((host) => clearFaults(host));

/**
 * The three real nodes with no fault, once the summary says `on` of each. It switches none on: a
 * situation that switches a node off switches it on again.
 */
async function cleanNodes(c: Client): Promise<void> {
  clearNodes();
  for (const host of NODES) await says(c, host, 'on');
}

/** Starts a job that holds c001 for longer than the requests of `busy`, and waits until it runs. */
async function occupy(c: Client, hosts: string): Promise<void> {
  await c.write(
    'c001',
    power('on', () => hosts)
  );
  await until(
    'the job that holds c001 to run',
    // It waits for the worker first, for a second at most.
    async () => (await newestJob(c, 'c001'))?.message === 'Running bluebanquise-power',
    JOB_MS
  );
}

const freed = (c: Client): Promise<void> =>
  until('c001 to be free', async () => (await newestJob(c, 'c001'))?.state !== 'running', JOB_MS);

/** The console of the host, asked with what an earlier answer gave, the first one by default. */
const consoleSince = (
  query: (last: { offset: number; inode: number }) => string,
  status = 200,
  answer = 'console/first'
): Step =>
  get((host, seen) => {
    const last = given(seen, answer) as { offset: number; inode: number };
    return `/api/hosts/${host}/console?${query(last)}`;
  }, status);

export const SITUATIONS: Situation<Client>[] = [
  {
    name: 'never',
    // The worker has not started. Supervision may have left faults: it runs first.
    real: { host: 'c001', prepare: async () => clearNodes() },
    lab: { host: 'c001', prepare: reset },
    cases: reads(404),
  },
  {
    name: 'healthy',
    real: {
      host: 'c001',
      prepare: async (c) => {
        NODES.forEach((host) => openConsole(host));
        startWorker();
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
      { name: 'console-viewer', step: get(ofHost('/console'), 403, { user: 'akim' }) },
      { name: 'jobs-viewer', step: get('/api/jobs', 403, { user: 'akim' }) },
      { name: 'job-viewer', step: get('/api/jobs/nope', 403, { user: 'akim' }) },
      { name: 'power-viewer', step: to('POST', '/api/power', 403, { user: 'akim', json: {} }) },
      { name: 'boot-viewer', step: to('POST', '/api/boot', 403, { user: 'akim', json: {} }) },
      { name: 'power-form', step: to('POST', '/api/power', 415, { form: 'a=b' }) },
      { name: 'path-unknown', step: get('/api/nope', 404) },
      { name: 'path-unknown-write', step: to('POST', '/api/nope', 404, { json: {} }) },
      { name: 'console-unknown', step: get('/api/hosts/nope/console', 404) },
      { name: 'jobs-unknown', step: get('/api/jobs?host=nope', 200) },
      { name: 'job-unknown', step: get('/api/jobs/nope', 404) },
      {
        name: 'job-unknown-uuid',
        step: get('/api/jobs/00000000-0000-4000-8000-000000000000', 404),
      },
      { name: 'summary-post', step: to('POST', '/api/summary', 405, { json: {} }) },
      { name: 'console-post', step: to('POST', ofHost('/console'), 405, { json: {} }) },
      { name: 'jobs-post', step: to('POST', '/api/jobs', 405, { json: {} }) },
      { name: 'job-delete', step: to('DELETE', '/api/jobs/nope', 405, { json: {} }) },
      { name: 'power-get', step: get('/api/power', 405) },
      { name: 'boot-put', step: to('PUT', '/api/boot', 405, { json: {} }) },
      { name: 'summary-head', step: to('HEAD', '/api/summary', 200) },
      { name: 'summary-options', step: to('OPTIONS', '/api/summary', 200) },
      { name: 'hosts', step: get('/api/hosts', 200) },
      { name: 'root', step: get('/', 200) },
      { name: 'page', step: get((host) => `/hosts/${host}`, 200) },
      { name: 'css', step: get('/static/bluebanquise-webui.css', 200) },
      { name: 'no-slash', step: get('', 302) },
      ...Object.entries({ list: [], broken: '{' }).map(([name, json]) => ({
        name: `body-${name}`,
        step: to('POST', '/api/power', 400, { json }),
      })),
      { name: 'action-unknown', step: power('explode', undefined, 400) },
      { name: 'device-unknown', step: boot('usb', undefined, 400) },
      ...Object.entries({
        missing: undefined,
        blank: '  ',
        number: 3,
        long: 'c001,'.repeat(201),
        character: 'c001;rm',
        unknown: 'nope',
        backwards: 'c[005-002]',
        'too-many': 'c[1-99999999]',
        'open-bracket': 'c[001',
        'empty-element': 'c001,',
      }).map(([name, hosts]) => ({
        name: `hosts-${name}`,
        step: to('POST', '/api/power', 400, { json: { hosts, action: 'on' } }),
      })),
    ],
  },
  {
    name: 'order',
    real: { host: 'c001', prepare: cleanNodes },
    lab: { host: 'c001', prepare: reset },
    cases: [
      { name: 'two-prefixes', step: power('on', () => 'g001,c001') },
      { name: 'one-prefix', step: power('on', () => 'c002,c001') },
      { name: 'twice', step: power('on', () => 'c001,c001') },
    ],
  },
  {
    name: 'power',
    real: { host: 'c002', prepare: cleanNodes },
    lab: { host: 'c002', prepare: reset },
    cases: [
      { name: 'on-again', step: power('on') },
      { name: 'boot-disk', step: boot('disk') },
      { name: 'boot-bios', step: boot('bios') },
      { name: 'reset', step: power('reset') },
      {
        name: 'log',
        step: get((_host, seen) => `/api/jobs/${resetJob(seen)}/log`, 200, {
          // Its lines have dates: what is compared is that it is the log of this reset.
          keep: (body, host) =>
            (body as { text: string }).text.includes(`[${host}] Reset.`)
              ? { text: 'the log of the reset' }
              : body,
        }),
      },
      {
        name: 'reset-viewer',
        step: get((_host, seen) => `/api/jobs/${resetJob(seen)}`, 403, { user: 'akim' }),
      },
      { name: 'two', step: power('on', () => 'c[001-002]') },
    ],
  },
  {
    name: 'off',
    real: { host: 'c002', prepare: cleanNodes },
    lab: { host: 'c002', prepare: reset },
    cases: [
      { name: 'off', step: power('off') },
      ...reads(200, {
        real: (c) => says(c, 'c002', 'off'),
        lab: (c) => says(c, 'c002', 'off'),
      }),
      { name: 'jobs', step: JOBS },
      { name: 'off-again', step: power('off') },
      { name: 'boot-pxe', step: boot('pxe') },
      { name: 'on', step: power('on') },
    ],
  },
  {
    name: 'busy',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await cleanNodes(c);
        // No power state is read either while it is slow: nothing here may wait for the summary.
        setFault('g001', 'bmc', 'slow');
        await occupy(c, 'c001,g001');
      },
    },
    lab: {
      host: 'c001',
      prepare: async (c) => {
        await reset();
        // 9 batches of 16 hosts, 1.3 s each.
        await occupy(c, 'c[001,033-160]');
      },
    },
    cases: [
      { name: 'jobs', step: JOBS },
      { name: 'reset', step: power('reset', undefined, 409) },
      { name: 'boot-two', step: boot('pxe', () => 'c[001-002]', 409) },
    ],
    after: {
      real: async (c) => {
        clearFaults('g001');
        await freed(c);
      },
      lab: freed,
    },
  },
  {
    name: 'console',
    real: { host: 'g001', prepare: cleanNodes },
    lab: { host: 'g001', prepare: reset },
    cases: [
      { name: 'first', step: get(ofHost('/console'), 200) },
      {
        name: 'nothing-new',
        step: consoleSince(({ offset, inode }) => `offset=${offset}&inode=${inode}`),
      },
      {
        name: 'grown',
        before: {
          real: async () => addToConsole('g001', 'root\r\n2026-12-24 09:30:36 Password: '),
          lab: async () => {
            await switchPower('g001', 'off');
            await switchPower('g001', 'on');
          },
        },
        step: consoleSince(({ offset, inode }) => `offset=${offset}&inode=${inode}`),
      },
      {
        // An offset counted wrong in `grown` would give again, or skip, what was written.
        name: 'caught-up',
        step: consoleSince(
          ({ offset, inode }) => `offset=${offset}&inode=${inode}`,
          200,
          'console/grown'
        ),
      },
      {
        name: 'other-inode',
        step: consoleSince(({ offset, inode }) => `offset=${offset}&inode=${inode + 1}`),
      },
      { name: 'past-the-end', step: consoleSince(({ inode }) => `offset=99999999&inode=${inode}`) },
      { name: 'negative', step: consoleSince(({ inode }) => `offset=-1&inode=${inode}`, 500) },
      { name: 'inode-alone', step: consoleSince(({ inode }) => `inode=${inode}`) },
      { name: 'offset-alone', step: consoleSince(({ offset }) => `offset=${offset}`, 400) },
      ...Object.entries({ empty: '', decimal: '1.5', word: 'x' }).map(([name, offset]) => ({
        name: `offset-${name}`,
        step: consoleSince(({ inode }) => `offset=${offset}&inode=${inode}`, 400),
      })),
    ],
  },
  {
    name: 'bmc',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        setFault('c002', 'bmc', 'dead');
        await says(c, 'c002', 'BMC error: could not discover Redfish system');
      },
    },
    // The world starts with this one.
    lab: { host: 'c330', prepare: reset },
    cases: [
      ...reads(),
      { name: 'on', step: power('on') },
      { name: 'boot-pxe', step: boot('pxe') },
      { name: 'two', step: power('on', (host) => `${host},g001`) },
      { name: 'jobs', step: JOBS },
    ],
  },
];

/** Where the text of a console starts, from the note that conmand writes at the head of a log. */
export function placeInConsole(text: string, host: string): string {
  if (text === '') return '';
  const first = text.split('\n').find((line) => line !== '') ?? '';
  return first.startsWith(`<ConMan> Console [${host}] log opened at`)
    ? 'from the start'
    : 'what is new';
}

/**
 * The run with the place of each console in place of its text, as each side has its own. Not a `keep`
 * of the cases: where the real pack answers an error, the lab gives a console with another status
 * than the case's.
 */
export function withoutConsoles(run: Run): Run {
  const seen = run.seen.map((one) => {
    const { body, host } = one;
    if (typeof body !== 'object' || body === null || !('reset' in body && 'text' in body))
      return one;
    // Anything but a string stays, for `compare` to show.
    if (typeof body.text !== 'string') return one;
    return { ...one, body: { ...body, text: placeInConsole(body.text, host) } };
  });
  return { ...run, seen };
}
