// The journal lines of the hosts, as Promtail ships them to Loki: a few a tick, from the units a
// host of its group runs.
import { hostRuns } from './power';
import { hex, int, pick } from './rng';
import { USERS } from './slurm';
import type { SimHost, SimLog, World } from './world';

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

// The node slurmctld names in a line: one of the first 64 CPU or GPU nodes, or of those the site has.
function slurmNode(w: World): string {
  const partition = pick(w.rand, ['cpu', 'gpu'] as const);
  const { hosts } = w.site.groups.find((g) => g.partition === partition)!;
  return hosts[(int(w.rand, 1, 64) - 1) % hosts.length];
}

// One line of a host: what its group runs, with the faults of the host.
function lineOf(w: World, h: SimHost): Omit<SimLog, 'ts' | 'host'> {
  const { rand } = w;
  const g = h.group.id;
  const r = rand();
  let unit = 'systemd';
  let level: SimLog['level'] = 'info';
  let text = 'Started dnf makecache.service - dnf makecache.';
  if (h.slurm !== null && h.slurm.jobs.length > 0 && r < 0.3) {
    const id = pick(rand, h.slurm.jobs);
    unit = 'slurmd';
    text = pick(rand, [
      `launch task StepId=${id}.0 request from UID:${int(rand, 1100, 1300)} GID:1200 HOST:10.10.0.1 PORT:${int(rand, 30000, 60000)}`,
      `_run_prolog: prolog with lock for job ${id} ran for 0 seconds`,
      `Launching batch job ${id} for UID ${int(rand, 1100, 1300)}`,
    ]);
  } else if (r < 0.46) {
    unit = 'sshd';
    text = `Accepted publickey for bluebanquise from 10.10.0.1 port ${int(rand, 30000, 60000)} ssh2: ED25519 SHA256:q1XkT…Zp4`;
  } else if (r < 0.56) {
    text = `Started Session ${int(rand, 1000, 9999)} of User bluebanquise.`;
  } else if (r < 0.62) {
    unit = 'chronyd';
    text = 'Selected source 10.10.0.1 (mg1)';
  } else if (g === 'fn_storage' && r < 0.85) {
    unit = 'kernel';
    level = rand() < 0.4 ? 'warning' : 'info';
    text = `Lustre: scratch-OST00${pad(int(rand, 0, 47))}: Client ${hex(rand, 8)}-${hex(rand, 4)} (at 10.20.${int(rand, 4, 9)}.${int(rand, 1, 250)}@o2ib) reconnecting`;
  } else if (g === 'fn_login' && r < 0.85) {
    unit = 'sshd';
    text = `Accepted keyboard-interactive/pam for ${pick(rand, USERS)} from 192.168.${int(rand, 10, 40)}.${int(rand, 2, 250)} port ${int(rand, 30000, 60000)} ssh2`;
  } else if (g === 'fn_management' && r < 0.9) {
    unit = 'slurmctld';
    text = `sched: Allocate JobId=${w.nextJob - int(rand, 1, 20)} NodeList=${slurmNode(w)} #CPUs=${pick(rand, [16, 32, 64, 128])} Partition=${pick(rand, ['cpu', 'gpu'])}`;
  } else if (h.group.gpus > 0 && r < 0.75) {
    unit = 'nvidia-persistenced';
    text = 'device 0000:41:00.0 - persistence mode enabled.';
  } else if (r < 0.7) {
    unit = 'kernel';
    level = 'warning';
    text =
      'perf: interrupt took too long (2504 > 2500), lowering kernel.perf_event_max_sample_rate to 79750';
  }
  const dmesg = h.faults.ssh_check_dmesg_errors;
  if (dmesg !== undefined && rand() < 0.5) {
    unit = 'kernel';
    level = 'error';
    text = dmesg;
  }
  if (h.inv.name === 'io07' && rand() < 0.5) {
    unit = 'smartd';
    level = 'error';
    text = 'Device: /dev/sdk [SAT], 8 Currently unreadable (pending) sectors';
  }
  return { unit, level, text };
}

/**
 * A step of the tick: 2 to 6 lines from hosts that run (`hostRuns`: booted, whatever their BMC
 * says), spread over the second that ends at `now`, so the lines stay in order. The log keeps the
 * last `caps.logs`.
 */
export function genLogs(w: World, now: number): void {
  const count = int(w.rand, 2, 6);
  for (let made = 0, tries = 0; made < count && tries < count * 20; tries++) {
    const h = pick(w.rand, w.hosts);
    if (!hostRuns(w, h)) continue;
    const ts = now - 1000 + Math.floor(((made + 1) * 1000) / (count + 1));
    w.logs.push({ ts, host: h.inv.name, ...lineOf(w, h) });
    made++;
  }
  if (w.logs.length > w.caps.logs) w.logs.splice(0, w.logs.length - w.caps.logs);
}
