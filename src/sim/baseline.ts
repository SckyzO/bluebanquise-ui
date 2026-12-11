// The state the world starts from: every state and color is visible from the start, as in the
// mockup (errors, maintenance, drains, a host off, a job a scenario follows).
import type { ActionJob, ClusterEvent } from '../data/model';
import { initialConsole } from './operation';
import { hex } from './rng';
import { fillCluster } from './slurm';
import { host, pushEvent, type World } from './world';

const HOUR = 3600e3;
const MINUTE = 60e3;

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
  const text = `failed: ${Object.keys(failed).join(', ')}`;
  pushEvent(w, supervisionEvent(name, 'Error', text, 'supervision', since));
}

function drain(w: World, name: string, reason: string): void {
  Object.assign(host(w, name).slurm!, { drain: true, reason });
}

function maintenance(w: World, name: string, reason: string, by: string, since: number): void {
  host(w, name).sup.maintenance = { since, by, reason };
  pushEvent(w, supervisionEvent(name, 'MaintenanceStart', reason, by, since));
}

function doneJob(
  w: World,
  pack: ActionJob['pack'],
  action: string,
  hosts: string[],
  by: string,
  started: number,
  reason = ''
): ActionJob {
  const results = Object.fromEntries(hosts.map((h) => [h, { ok: true, detail: action }]));
  const id = hex(w.rand, 6);
  return {
    id,
    pack,
    action,
    hosts,
    by,
    reason,
    state: 'success',
    started,
    ended: started + 4000,
    done: hosts.length,
    results,
  };
}

/** Puts a new world in the baseline state. */
export function baseline(w: World, now: number): void {
  for (const h of w.hosts) h.console = initialConsole(h.inv.name);
  const dmesg = 'ssh_check_dmesg_errors';
  host(w, 'c017').console.push(
    '[10834.551902] EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0'
  );
  latch(
    w,
    'c017',
    {
      [dmesg]:
        'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm slurmstepd: reading directory lblock 0',
    },
    now - 3 * HOUR
  );
  drain(w, 'c017', `supervision: ${dmesg}`);
  pushEvent(
    w,
    supervisionEvent(
      'c017',
      'Action',
      `on_fail: scontrol update nodename=c017 state=drain reason="supervision: ${dmesg}" → exit 0`,
      'supervision',
      now - 3 * HOUR + 2000
    )
  );

  latch(
    w,
    'io07',
    {
      ssh_check_disk_smart:
        '/dev/sdk: SMART overall-health FAILED · 8 currently unreadable (pending) sectors',
    },
    now - 52 * MINUTE
  );

  latch(
    w,
    'c145',
    { ssh_check_services: 'slurmd inactive (failed) · sshd active' },
    now - 41 * MINUTE
  );
  Object.assign(host(w, 'c145').slurm!, { down: true, reason: 'Not responding' });

  host(w, 'c330').power = { state: 'bmc', detail: 'Redfish timeout after 10 s' };
  latch(
    w,
    'c330',
    { check_bmc: `Redfish: no answer from c330-bmc (${host(w, 'c330').inv.bmcIp}) after 10 s` },
    now - 2.2 * HOUR
  );

  for (const name of ['c211', 'c212']) {
    maintenance(w, name, 'DIMM B2 swap', 'jdoe', now - 2 * HOUR);
    drain(w, name, '[jdoe] DIMM B2 swap');
  }
  host(w, 'c212').power = { state: 'off', detail: '' };
  host(w, 'c212').console.push('[conman] power off through bluebanquise-power');

  maintenance(w, 'g013', 'GPU firmware update', 'mlefevre', now - 5 * HOUR);
  drain(w, 'g013', '[mlefevre] GPU firmware update');
  pushEvent(
    w,
    supervisionEvent(
      'g013',
      'Note',
      'Firmware 96.00.AF staged, waiting for vendor ack',
      'mlefevre',
      now - 4 * HOUR
    )
  );

  drain(w, 'c098', '[mlefevre] IB link flapping, investigating');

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
    start,
    submit: start - 90e3,
    pinned: true,
  });
  g042.alloc = g042.cpus;
  g042.jobs.push(48107);

  // Just added to the inventory, never probed.
  for (const name of ['c301', 'c302', 'c303']) host(w, name).sup.probed = false;

  w.actions.push(
    doneJob(w, 'operation', 'power off', ['c212'], 'jdoe', now - 2 * HOUR + 90e3),
    doneJob(w, 'slurm', 'drain', ['c211', 'c212'], 'jdoe', now - 2 * HOUR - MINUTE, 'DIMM B2 swap'),
    doneJob(w, 'supervision', 'probe', ['g013'], 'mlefevre', now - 4.5 * HOUR)
  );
  w.events.sort((a, b) => b.ts - a.ts);

  // After everything above: the nodes out of production get no job.
  fillCluster(w, now);
}
