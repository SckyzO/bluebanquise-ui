// Supervision: the same situations on the real pack and on the lab, and the requests sent in each.
// The two sides hold different hosts. Situations run in this order, on each side.
import { until, type Client, type Step } from '../client.ts';
import { clearFaults, setFault, startProbes } from '../nodes.ts';
import type { Expected } from '../report.ts';
import type { Part } from '../seen.ts';
import { gpuAbove, nextStep, power, reset, select } from '../world.ts';

export interface Case {
  name: string;
  step: Step;
}
export interface Situation {
  name: string;
  real: { host: string; prepare: (c: Client) => Promise<void> };
  lab: { host: string; prepare: (c: Client) => Promise<void> };
  /** Run before the reads. */
  first?: Case[];
  /** What `Client.read` records, after `first`: everything by default, nothing, or the events alone. */
  reads?: false | 'events';
  /** The kinds of the events the real pack writes, none by default. */
  events?: string[];
  /** Run after the reads. */
  cases?: Case[];
  /** Per probe, the cause that its output must name. */
  names?: Record<string, RegExp>;
}

const NODES = ['c001', 'c002', 'g001'];
const EXT4 = 'crit|EXT4-fs error (device nvme0n1p3)';
const XID = 'err|NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.';

const on = (method: string, action: string, status: number, more: Partial<Step> = {}): Step => ({
  method,
  path: (host) => `/api/hosts/${host}/${action}`,
  status,
  ...more,
});
const at = (method: string, path: string, status: number, more: Partial<Step> = {}): Step => ({
  method,
  path: () => path,
  status,
  ...more,
});
const acknowledge = on('POST', 'acknowledge', 200, { json: { reason: 'fixed' } });
const startMaintenance = (status: number) =>
  on('POST', 'maintenance', status, { json: { reason: ' why ' } });
const stopMaintenance = (status: number) =>
  on('DELETE', 'maintenance', status, { json: { reason: 'why' } });
const probe = on('POST', 'probe', 202, { json: {}, follow: true });

/** The real nodes healthy again: no fault, no maintenance, no error left to acknowledge. */
async function cleanNodes(c: Client): Promise<void> {
  NODES.forEach((host) => clearFaults(host));
  for (const { host, state, latched, maintenance } of await c.hosts()) {
    if (maintenance) await c.write(host, stopMaintenance(200));
    if (state !== 'ok') await c.probe(host);
    if (latched) await c.write(host, acknowledge);
  }
}

/** The lab's on_fail writes an Action event 1.6 s after a new error: without the wait, it comes and goes. */
const actionOf = (c: Client, host: string): Promise<void> =>
  until(
    `the Action event of ${host}`,
    async () => (await c.events(host)).some((event) => event.kind === 'Action'),
    20_000
  );

export const SITUATIONS: Situation[] = [
  {
    name: 'never',
    // The probe daemon has not started.
    real: { host: 'c001', prepare: async () => {} },
    lab: { host: 'c301', prepare: reset },
  },
  {
    name: 'healthy',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await startProbes({
          nodes: NODES.map((host) => ({ host })),
          probed: async (host) =>
            (await c.hosts()).some((entry) => entry.host === host && entry.last_probe !== null),
        });
        await c.probe('c001');
      },
    },
    lab: {
      host: 'c001',
      prepare: async (c) => {
        await reset(c);
        await c.probe('c001');
      },
    },
  },
  {
    name: 'healthy-gpu',
    real: { host: 'g001', prepare: async (c) => void (await c.probe('g001')) },
    lab: { host: 'g001', prepare: async (c) => void (await c.probe('g001')) },
  },
  {
    name: 'protocol',
    real: { host: 'c001', prepare: async () => {} },
    lab: { host: 'c001', prepare: async () => {} },
    reads: false,
    cases: [
      { name: 'hosts-no-login', step: at('GET', '/api/hosts', 401, { user: null }) },
      { name: 'hosts-wrong-password', step: at('GET', '/api/hosts', 401, { password: 'x' }) },
      { name: 'hosts-viewer', step: at('GET', '/api/hosts', 403, { user: 'akim' }) },
      { name: 'probe-viewer', step: on('POST', 'probe', 403, { user: 'akim', json: {} }) },
      { name: 'probe-form', step: on('POST', 'probe', 415, { form: 'a=b' }) },
      { name: 'host-unknown', step: at('GET', '/api/hosts/nope', 404) },
      {
        name: 'acknowledge-unknown',
        step: at('POST', '/api/hosts/nope/acknowledge', 404, { json: { reason: 'why' } }),
      },
      { name: 'path-unknown', step: at('GET', '/api/nope', 404) },
      { name: 'path-unknown-write', step: at('POST', '/api/nope', 404, { json: {} }) },
      { name: 'hosts-slash', step: at('GET', '/api/hosts/', 404) },
      { name: 'hosts-put', step: at('PUT', '/api/hosts', 405, { json: {} }) },
      { name: 'hosts-post', step: at('POST', '/api/hosts', 405, { json: {} }) },
      { name: 'hosts-delete', step: at('DELETE', '/api/hosts', 405, { json: {} }) },
      { name: 'probe-get', step: on('GET', 'probe', 405) },
      { name: 'maintenance-get', step: on('GET', 'maintenance', 405) },
      { name: 'maintenance-patch', step: on('PATCH', 'maintenance', 405, { json: {} }) },
      { name: 'hosts-head', step: at('HEAD', '/api/hosts', 200) },
      { name: 'hosts-options', step: at('OPTIONS', '/api/hosts', 200) },
      { name: 'job-unknown', step: at('GET', '/api/jobs/nope', 404) },
      {
        name: 'job-unknown-uuid',
        step: at('GET', '/api/jobs/00000000-0000-4000-8000-000000000000', 404),
      },
      ...Object.entries({
        'no-reason': {},
        'blank-reason': { reason: '  ' },
        'long-reason': { reason: 'x'.repeat(1001) },
        'two-lines': { reason: 'a\nb' },
        'number-reason': { reason: 3 },
        'bad-json': '{',
      }).map(([name, json]) => ({
        name: `acknowledge-${name}`,
        step: on('POST', 'acknowledge', 400, { json }),
      })),
      {
        name: 'acknowledge-nothing',
        step: on('POST', 'acknowledge', 409, { json: { reason: 'why' } }),
      },
      { name: 'maintenance-stop-nothing', step: stopMaintenance(409) },
      {
        name: 'probe',
        step: { ...probe, headers: { 'X-BlueBanquise-Job': 'lab-packs' } },
      },
      // The two routes BBUI proposes (lab/reference/README.md, proposal 6).
      { name: 'host-config', step: on('GET', 'config', 404) },
      { name: 'groups', step: at('GET', '/api/groups', 404) },
      { name: 'host-summary', step: on('GET', 'summary', 200) },
      { name: 'root', step: at('GET', '/', 200) },
      { name: 'page', step: { method: 'GET', path: (host) => `/hosts/${host}`, status: 200 } },
      { name: 'css', step: at('GET', '/static/bluebanquise-webui.css', 200) },
      { name: 'no-slash', step: at('GET', '', 302) },
      // Last: the real pack writes an event.
      { name: 'notes', step: on('POST', 'notes', 200, { json: { text: 'a note' } }) },
    ],
  },
  {
    name: 'maintenance',
    real: { host: 'c001', prepare: (c) => c.forgetEvents('c001') },
    lab: { host: 'c001', prepare: (c) => c.forgetEvents('c001') },
    first: [{ name: 'start', step: startMaintenance(200) }],
    events: ['MaintenanceStart'],
    cases: [
      { name: 'start-again', step: startMaintenance(409) },
      { name: 'stop', step: stopMaintenance(200) },
    ],
  },
  {
    name: 'klog',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await cleanNodes(c);
        await c.forgetEvents('c001');
        setFault('c001', 'dmesg', EXT4);
        await c.probe('c001');
      },
    },
    // The world starts with this error latched on c017.
    lab: {
      host: 'c017',
      prepare: async (c) => {
        await reset(c);
        await c.write('c017', acknowledge);
        await c.forgetEvents('c017');
        await c.probe('c017');
        await actionOf(c, 'c017');
      },
    },
    names: { ssh_check_dmesg_errors: /EXT4-fs error/ },
    events: ['Error'],
    cases: [{ name: 'probe', step: probe }],
  },
  {
    name: 'no-ssh',
    real: {
      host: 'c002',
      prepare: async (c) => {
        await cleanNodes(c);
        await c.forgetEvents('c002');
        setFault('c002', 'no-ssh', '');
        await c.probe('c002');
      },
    },
    lab: {
      host: 'c002',
      prepare: async (c) => {
        await reset(c);
        await c.forgetEvents('c002');
        await power('c002', 'off');
        await c.probe('c002');
        await actionOf(c, 'c002');
      },
    },
    names: { ssh_check_services: /SSH connection to the host failed/ },
    events: ['Error'],
    cases: [{ name: 'probe', step: probe }],
  },
  {
    // The error of no-ssh is over, and nobody has acknowledged it.
    name: 'over',
    real: {
      host: 'c002',
      prepare: async (c) => {
        clearFaults('c002');
        await c.probe('c002');
      },
    },
    lab: {
      host: 'c002',
      prepare: async (c) => {
        await power('c002', 'on');
        await c.probe('c002');
      },
    },
    events: ['Error'],
    cases: [{ name: 'acknowledge', step: acknowledge }],
  },
  {
    name: 'gpu-hot',
    real: {
      host: 'g001',
      prepare: async (c) => {
        await cleanNodes(c);
        await c.forgetEvents('g001');
        setFault('g001', 'gpus', '52\n52\n92\n52');
        await c.probe('g001');
      },
    },
    lab: {
      host: 'g042',
      prepare: async (c) => {
        await reset(c);
        await select('gpu');
        await c.forgetEvents('g042');
        await nextStep();
        // The probe fails above 85, in whole degrees.
        await gpuAbove('g042', 2, 88);
        await c.probe('g042');
        await actionOf(c, 'g042');
      },
    },
  },
  {
    name: 'gpu-xid',
    real: {
      host: 'g001',
      prepare: async (c) => {
        await c.forgetEvents('g001');
        setFault('g001', 'dmesg', XID);
        await c.probe('g001');
      },
    },
    // Acknowledged, so that the lab writes a new Error: the real pack passed until now.
    lab: {
      host: 'g042',
      prepare: async (c) => {
        await c.write('g042', acknowledge);
        await c.forgetEvents('g042');
        await nextStep();
        await c.probe('g042');
        await actionOf(c, 'g042');
      },
    },
    names: { ssh_check_gpu_nvidia: /Xid/ },
    events: ['Error'],
  },
  {
    name: 'gpu-lost',
    real: {
      host: 'g001',
      prepare: async (c) => {
        await c.write('g001', acknowledge);
        await c.forgetEvents('g001');
        setFault('g001', 'gpus', '52\n52\n52');
        await c.probe('g001');
      },
    },
    lab: {
      host: 'g042',
      prepare: async (c) => {
        await c.write('g042', acknowledge);
        await c.forgetEvents('g042');
        await nextStep();
        await nextStep();
        await c.probe('g042');
        await actionOf(c, 'g042');
      },
    },
    names: { ssh_check_gpu_nvidia: /Xid/ },
    events: ['Error'],
  },
  {
    // The events the lab's world starts with, against those of the same error.
    name: 'starting-events',
    real: {
      host: 'c001',
      prepare: async (c) => {
        await cleanNodes(c);
        await c.forgetEvents('c001');
        setFault('c001', 'dmesg', EXT4);
        await c.probe('c001');
      },
    },
    lab: { host: 'c017', prepare: reset },
    reads: 'events',
    events: ['Error'],
  },
];

/** What each case must give, by its name. */
export function expectedOf(situations: Situation[]): Map<string, Expected> {
  const expected = new Map<string, Expected>();
  for (const { name, first = [], reads, events = [], cases = [], names } of situations) {
    for (const one of [...first, ...cases]) {
      const { method, status, follow } = one.step;
      const parts: Part[] = ['answer'];
      if (follow) parts.push('job');
      if (!['GET', 'HEAD', 'OPTIONS'].includes(method)) parts.push('audit');
      expected.set(`${name}/${one.name}`, { status, parts });
    }
    if (reads === false) continue;
    expected.set(`${name}/events`, { parts: ['events'], events });
    if (reads === 'events') continue;
    const answer: Expected = { status: 200, parts: ['answer'] };
    expected.set(`${name}/host`, names === undefined ? answer : { ...answer, names });
    expected.set(`${name}/summary`, { ...answer, listed: true });
    expected.set(`${name}/hosts`, { ...answer, listed: true });
    expected.set(`${name}/exporter`, { parts: ['series'] });
  }
  return expected;
}
