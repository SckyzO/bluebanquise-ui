// The state the world starts from: every state and color is visible from the start, as in the
// mockup (errors, maintenance, drains, a host off, a job a scenario follows).
import { required } from '../data/inventoryFacts';
import type { ActionJob, ClusterEvent } from '../data/model';
import { expand } from '../data/nodeset';
import type { PlanKind } from '../data/plans';
import { HOUR } from '../data/validate';
import { computeAlerts } from './alerts';
import { addLogbookEntry, addNote, claimHosts, markRead, recordAction } from './bbui';
import { genLogs } from './logs';
import { consolePush, initialConsole, NO_BMC } from './operation';
import { createPlan } from './planner';
import { uuid, uuidFromSix } from './rng';
import { forMs } from './rules';
import { fillCluster } from './slurm';
import { host, pushEvent, type SimAlert, type SimAction, type World } from './world';

const MINUTE = 60e3;
const DAY = 24 * HOUR;

const supervisionEvent = (
  host: string,
  kind: ClusterEvent['kind'],
  text: string,
  user: string,
  ts: number
): Omit<ClusterEvent, 'id'> => ({ ts, host, src: 'supervision', kind, text, user });

// The probe passes fail on these probes since `since`: the error is latched.
function latch(w: World, name: string, failed: Record<string, string>, since: number): void {
  const h = host(w, name);
  h.faults = Object.fromEntries(Object.entries(failed).filter(([n]) => n !== 'check_bmc'));
  h.sup.failed = failed;
  h.sup.latched = true;
  const text = `Failed: ${Object.keys(failed).join(', ')}`;
  pushEvent(w, supervisionEvent(name, 'Error', text, 'supervision', since));
}

function drain(w: World, name: string, reason: string, at: number): void {
  Object.assign(host(w, name).slurm!, { drain: true, reason, reasonAt: at });
}

function maintenance(w: World, name: string, reason: string, by: string, since: number): void {
  host(w, name).sup.maintenance = { since, by, reason };
  pushEvent(w, supervisionEvent(name, 'MaintenanceStart', reason, by, since));
}

// What the journal holds from before the run, for its search: older than 8 days, out of the week
// Now looks back on, and none on c017 or c211, whose step 1 the host page's tests count on. Written
// oldest first, so the ids follow the time as in a real store. The store only: no pack's state
// changes.
function storeHistory(w: World, now: number): void {
  const io = ['io05', 'io06'];
  const ost = 'Lustre OST rebuild after a controller failure';
  recordAction(w, { hosts: io, action: 'Start maintenance', text: ost }, 'alice', now - 88 * DAY);
  recordAction(
    w,
    { hosts: io, action: 'End maintenance', text: 'OSTs rebuilt, scrub clean' },
    'alice',
    now - 86 * DAY
  );
  addLogbookEntry(
    w,
    'c145',
    { text: 'NVMe swapped', part: 'NVMe 3.84 TB U.2', serial: 'S6EUNX0T187', ticket: 'RMA 87120' },
    'jdoe',
    now - 73 * DAY
  );
  addNote(
    w,
    expand('g[017-032]'),
    'Driver 570 rolled out, nvidia-smi clean on all 16',
    'mlefevre',
    now - 47 * DAY
  );
  addNote(w, expand('c[321-352]'), 'BMC firmware 2.14 to 2.16', 'alice', now - 33 * DAY);
  recordAction(
    w,
    { hosts: ['login3'], action: 'Power reset', text: 'Hung on an NFS mount, no console' },
    'jdoe',
    now - 12 * DAY
  );
}

// What the store holds from the last day, written oldest first as the history is: the claims Now
// shows as Taken, the notes on them, the two returns of Back today after their logbook entries, and
// jdoe's last visit. Each claim is on a node that is not clear, so the worker keeps it; no note on
// c017 or c211. The store only.
function storeRecent(w: World, now: number): void {
  addNote(w, ['c098'], 'IB port 1 errors climb, cable to check', 'mlefevre', now - 20 * HOUR);
  markRead(w, 'jdoe', now - 16 * HOUR);
  claimHosts(w, ['g013'], 'mlefevre', false, now - 5 * HOUR);
  addNote(
    w,
    ['g013'],
    'Firmware 96.00.AF staged, waiting for vendor ack',
    'mlefevre',
    now - 4 * HOUR
  );
  const dimm = 'DIMM A1 swapped';
  addLogbookEntry(
    w,
    'c122',
    { text: dimm, part: null, serial: null, ticket: null },
    'mlefevre',
    now - 4 * HOUR
  );
  const c122 = { hosts: ['c122'], outSince: now - 27 * HOUR };
  const back = now - 3 * HOUR - 15 * MINUTE;
  recordAction(w, { ...c122, action: 'End maintenance', text: dimm }, 'mlefevre', back);
  recordAction(w, { ...c122, action: 'Resume', text: '' }, 'mlefevre', back);
  claimHosts(w, ['c098'], 'alice', false, now - 2 * HOUR - 40 * MINUTE);
  claimHosts(w, ['c211', 'c212'], 'jdoe', false, now - HOUR - 50 * MINUTE);
  addLogbookEntry(
    w,
    'c211',
    {
      text: 'DIMM B2 replaced',
      part: '32 GB DDR5 RDIMM',
      serial: 'S2B2C211',
      ticket: 'RMA 88217',
    },
    'jdoe',
    now - 90 * MINUTE
  );
  addLogbookEntry(
    w,
    'c088',
    { text: 'Fan replaced', part: null, serial: null, ticket: null },
    'alice',
    now - HOUR
  );
  recordAction(
    w,
    { hosts: ['c088'], action: 'Resume', text: '', outSince: now - 3 * HOUR - 52 * MINUTE },
    'alice',
    now - 40 * MINUTE
  );
  claimHosts(w, ['io11'], 'jdoe', false, now - 30 * MINUTE);
  addNote(w, ['io11'], 'Purging old scratch, 4 TB to go', 'jdoe', now - 25 * MINUTE);
  claimHosts(w, ['c017'], 'mlefevre', false, now - 20 * MINUTE);
}

// The plans of the Operations spec (section 9), made after the other store seeds (they draw
// nothing), their created entries two days back: older than jdoe's last visit and the last day,
// newer than the history. Day 1 starts at the next UTC midnight, so no step comes within 8 hours;
// each plan drains at its start, and its author intervenes. The store only: their steps are timers.
function storePlans(w: World, now: number): void {
  const today = Math.floor(now / DAY) * DAY;
  const plan = (
    kind: PlanKind,
    set: string,
    reason: string,
    by: string,
    [day, from, to]: [number, number, number]
  ) => {
    const startsAt = today + day * DAY + from * HOUR;
    const endsAt = today + day * DAY + to * HOUR;
    const input = { kind, hosts: expand(set), reason, drainAt: startsAt, startsAt, endsAt };
    createPlan(w, { ...input, assignee: by }, by, now - 2 * DAY);
  };
  plan('maintenance', 'c[033-064]', 'rack r02 firmware', 'mlefevre', [1, 8, 12]);
  plan('drain', 'c[353-368]', 'Storage move', 'alice', [2, 12, 16]);
  plan('update', 'g[001-032]', 'Slurm 24.05.5 on partition gpu', 'jdoe', [3, 8, 14]);
}

const JOB_MS = 4000;

// A job that ended well before the run; `detail` is what its pack writes of a host.
function doneJob(
  w: World,
  pack: ActionJob['pack'],
  action: string,
  hosts: string[],
  detail: (host: string) => string,
  by: string,
  started: number,
  reason = ''
): SimAction {
  const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: detail(h) }]));
  return {
    id: uuidFromSix(w.rand),
    pack,
    action,
    hosts,
    by,
    reason,
    state: 'success',
    started,
    ended: started + JOB_MS,
    done: hosts.length,
    results,
  };
}

// The rules of Prometheus that fire in the baseline, whatever the hosts do. mg1's memory follows
// its alert, so its charts and the lab's node_exporter agree with it.
const staticAlert = (
  a: Pick<SimAlert, 'name' | 'severity' | 'host' | 'summary'> & Partial<SimAlert>,
  now: number
): SimAlert => ({ since: now, state: 'firing', derived: false, ...a });

// Since when the alerts that follow the hosts have fired: their causes are in the baseline.
const DERIVED_AGE: Record<string, number> = {
  'BlueBanquiseHostError|c017': 3 * HOUR,
  'BlueBanquiseHostError|io07': 52 * MINUTE,
  'BlueBanquiseHostError|c145': 41 * MINUTE,
  'BlueBanquiseHostError|c330': 2.2 * HOUR,
  'NodeBMCUnreachable|c330': 2.2 * HOUR,
  'NodeDown|c212': 2 * HOUR - 90e3,
};

function baselineAlerts(w: World, now: number): void {
  // mg1 ran out of memory 205 s before the demo opens: its alert is pending since then, and fires
  // 95 s after.
  const outOfMemory = now - 205e3;
  host(w, 'mg1').outOfMemorySince = outOfMemory;
  const memoryAlert = { name: 'HostOutOfMemory', severity: 'warning' } as const;
  w.alerts.push(
    staticAlert(
      {
        name: 'LustreOSTSpaceLow',
        severity: 'warning',
        host: 'io11',
        summary: 'scratch-OST0016 is 91% full',
        since: now - 7 * HOUR,
      },
      now
    ),
    staticAlert(
      {
        name: 'NodeHighLoad',
        severity: 'warning',
        host: 'login3',
        summary: 'Load 1m is 96 on login3 (64 threads)',
        since: now - 18 * MINUTE,
      },
      now
    ),
    staticAlert(
      {
        name: 'SlurmNodesDrainedLong',
        severity: 'info',
        host: null,
        summary: '2 nodes drained for more than 24 h',
        since: now - 20 * HOUR,
      },
      now
    ),
    staticAlert(
      {
        name: 'NodeClockSkew',
        severity: 'warning',
        host: 'svc4',
        summary: 'Clock of svc4 is 2.4 s off',
        since: now - 3 * HOUR,
      },
      now
    ),
    staticAlert(
      {
        ...memoryAlert,
        host: 'mg1',
        summary: 'Memory available below 10% on mg1',
        state: 'pending',
        since: outOfMemory,
        fireAt: outOfMemory + forMs(memoryAlert),
      },
      now
    )
  );
  computeAlerts(w, now);
  for (const a of w.alerts) {
    const age = a.derived ? DERIVED_AGE[`${a.name}|${a.host}`] : undefined;
    if (age !== undefined) a.since = now - age;
  }
  w.silences.push({
    id: uuid(w.rand),
    matchers: { alertname: 'NodeClockSkew', hosts: ['svc4'] },
    createdBy: 'akim',
    comment: 'chrony rework on svc4',
    startsAt: now - 2 * HOUR,
    endsAt: now + 4 * HOUR,
    updatedAt: now - 2 * HOUR,
  });
}

/** Puts a new world in the baseline state. */
export function baseline(w: World, now: number): void {
  for (const h of w.hosts) h.console = initialConsole(h.inv.name, h.upAt);
  const dmesg = 'ssh_check_dmesg_errors';
  const ext4 =
    'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0';
  consolePush(w, host(w, 'c017'), `[10834.551902] ${ext4}`, now - 3 * HOUR);
  latch(w, 'c017', { [dmesg]: ext4 }, now - 3 * HOUR);
  drain(w, 'c017', `supervision: ${dmesg}`, now - 3 * HOUR + 2000);
  pushEvent(
    w,
    supervisionEvent(
      'c017',
      'Action',
      'on_fail exited with code 0',
      'supervision',
      now - 3 * HOUR + 2000
    )
  );

  latch(
    w,
    'io07',
    {
      ssh_check_disk_smart:
        '/dev/sdk: SMART overall-health FAILED, 8 currently unreadable (pending) sectors',
    },
    now - 52 * MINUTE
  );

  latch(
    w,
    'c145',
    { ssh_check_services: 'slurmd inactive (failed), sshd active' },
    now - 41 * MINUTE
  );
  Object.assign(host(w, 'c145').slurm!, {
    down: true,
    reason: 'Not responding',
    reasonAt: now - 41 * MINUTE,
  });

  const bmc = required(host(w, 'c330').inv.bmcIp, 'the BMC address of c330');
  host(w, 'c330').power = { state: 'bmc', detail: NO_BMC };
  latch(
    w,
    'c330',
    { check_bmc: `Redfish: no answer from c330-bmc (${bmc}) after 10 s` },
    now - 2.2 * HOUR
  );

  for (const name of ['c211', 'c212']) {
    maintenance(w, name, 'DIMM B2 swap', 'jdoe', now - 2 * HOUR);
    // At the end of its job, below.
    drain(w, name, '[jdoe] DIMM B2 swap', now - 2 * HOUR - MINUTE + JOB_MS);
  }
  // Powered off for the swap, 90 s later: Slurm lost it then.
  host(w, 'c212').power = { state: 'off', detail: '' };
  Object.assign(host(w, 'c212').slurm!, {
    down: true,
    reason: '[jdoe] DIMM B2 swap : Not responding',
    reasonAt: now - 2 * HOUR + 90e3,
  });

  maintenance(w, 'g013', 'GPU firmware update', 'mlefevre', now - 5 * HOUR);
  drain(w, 'g013', '[mlefevre] GPU firmware update', now - 5 * HOUR);
  storeHistory(w, now);
  storeRecent(w, now);
  storePlans(w, now);

  drain(w, 'c098', '[mlefevre] IB link flapping, investigating', now - 26 * HOUR);

  // g042 runs the long training job a scenario follows.
  const g042 = host(w, 'g042').slurm!;
  const start = now - 5.3 * HOUR;
  w.running.set(48107, {
    id: 48107,
    name: 'train_llm',
    user: 'cnguyen',
    account: 'ai-lab',
    partition: 'gpu',
    nodes: ['g042'],
    cpus: g042.cpus,
    per: g042.cpus,
    shared: false,
    start,
    submit: start - 90e3,
    pinned: true,
  });
  g042.alloc = g042.cpus;
  g042.gpuAlloc = g042.gpus;
  g042.jobs.push(48107);

  // Just added to the inventory, never probed.
  for (const name of ['c301', 'c302', 'c303']) host(w, name).sup.probed = false;

  w.actions.push(
    doneJob(
      w,
      'operation',
      'power off',
      ['c212'],
      () => 'powered off',
      'jdoe',
      now - 2 * HOUR + 90e3
    ),
    doneJob(
      w,
      'slurm',
      'drain',
      ['c211', 'c212'],
      (h) => `${h} drained`,
      'jdoe',
      now - 2 * HOUR - MINUTE,
      'DIMM B2 swap'
    ),
    doneJob(
      w,
      'supervision',
      'probe',
      ['g013'],
      () => 'every probe passed',
      'mlefevre',
      now - 4.5 * HOUR
    )
  );
  w.events.sort((a, b) => b.ts - a.ts);

  // After everything above: the nodes Slurm does not schedule on (drained, down, in maintenance,
  // powered off) get no job; c330, whose BMC alone fails, takes jobs as Slurm would.
  fillCluster(w, now);

  baselineAlerts(w, now);
  // c017's kernel still reports the error that drained it: its last line comes just before the last
  // two minutes, so the host page shows it at load whatever hosts those minutes draw. It draws
  // nothing from the seed.
  w.logs.push({
    ts: now - 121_000,
    host: 'c017',
    unit: 'kernel',
    level: 'error',
    text: ext4,
  });
  // The last two minutes of the journals.
  for (let i = 120; i > 0; i--) genLogs(w, now - i * 1000);
}
