// The state the small cluster starts from: a few things at once, on 20 hosts.
import { expand } from '../data/nodeset';
import { HOUR } from '../data/validate';
import { computeAlerts } from './alerts';
import { dateAlerts, doneJob, drain, latch, maintenance, staticAlert } from './baselineParts';
import { addNote, claimHosts, markRead } from './bbui';
import { genLogs } from './logs';
import { initialConsole } from './operation';
import { createPlan } from './planner';
import { forMs } from './rules';
import { fillCluster } from './slurm';
import type { World } from './world';

const DAY = 24 * HOUR;

/** Puts a new world in the state the small cluster starts from. */
export function baselineSmall(w: World, now: number): void {
  for (const h of w.hosts) h.console = initialConsole(h.inv.name, h.upAt);

  const failed = now - 3 * HOUR;
  const dmesg = 'ssh_check_dmesg_errors';
  latch(
    w,
    'c03',
    { [dmesg]: 'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074' },
    failed
  );
  drain(w, 'c03', `supervision: ${dmesg}`, failed + 2000);
  drain(w, 'c07', '[mlefevre] IB link flapping, investigating', now - 26 * HOUR);
  const update = 'GPU firmware update';
  maintenance(w, 'g02', update, 'mlefevre', now - 5 * HOUR);
  drain(w, 'g02', `[mlefevre] ${update}`, now - 5 * HOUR);

  // The store, oldest first, so the ids follow the time as in a real one.
  const startsAt = (Math.floor(now / DAY) + 1) * DAY + 8 * HOUR;
  createPlan(
    w,
    {
      kind: 'maintenance',
      hosts: expand('c[09-12]'),
      reason: 'BIOS update',
      drainAt: startsAt,
      startsAt,
      endsAt: startsAt + 4 * HOUR,
      assignee: 'jdoe',
    },
    'jdoe',
    now - 2 * DAY
  );
  addNote(w, ['c07'], 'IB port 1 errors climb, cable to check', 'mlefevre', now - 20 * HOUR);
  markRead(w, 'jdoe', now - 16 * HOUR);
  claimHosts(w, ['g02'], 'mlefevre', false, now - 5 * HOUR);
  w.actions.push(
    doneJob(
      w,
      'supervision',
      'probe',
      ['g02'],
      () => 'every probe passed',
      'mlefevre',
      now - 4.5 * HOUR
    )
  );
  w.events.sort((a, b) => b.ts - a.ts);

  // After what is out of production, which takes no job.
  fillCluster(w, now);

  const spaceLow = {
    name: 'LustreOSTSpaceLow',
    severity: 'warning',
    host: 'io2',
    summary: 'scratch-OST0003 is 91% full',
    since: now - 7 * HOUR,
  } as const;
  // c07 has been drained since the day before.
  const drainedLong = {
    name: 'SlurmNodesDrainedLong',
    severity: 'info',
    host: null,
    summary: '1 node drained for more than 24 h',
    since: now - 2 * HOUR,
  } as const;
  w.alerts.push(staticAlert(spaceLow, now), staticAlert(drainedLong, now));
  computeAlerts(w, now);
  dateAlerts(w, new Map([['c03', failed]]), forMs);

  // The last two minutes of the journals.
  for (let i = 120; i > 0; i--) genLogs(w, now - i * 1000);
}
