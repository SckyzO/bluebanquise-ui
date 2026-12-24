// Operation: the power and boot actions of the pack (bluebanquise-operation-api, which runs
// `bluebanquise-power --json --parallel 16` through its worker), and the conman console of each
// host.
import { required } from '../data/inventoryFacts';
import { fromConsole } from '../data/normalize/console';
import { POWER_ACTIONS, type ConsoleLine, type PowerAction } from '../data/model';
import { audit, refuseIfBusy, startJob } from './jobs';
import { killJobs, loseNode, restoreNode } from './slurm';
import { consoleWire } from './serialize/console';
import { after, host, type SimHost, type World } from './world';

// bluebanquise-power runs 16 hosts at a time (--parallel 16); the demo gives a batch 1.3 s.
const PARALLEL = 16;
const BATCH_MS = 1300;
// Time between two lines of a boot, and the time the host needs after the last one to be up.
const LINE_MS = 260;
const SETTLE_MS = 920;

// The action of the pack API of each of ours (lib/common.py ACTIONS): the device of the next boot
// is another action than the power.
const PACK_ACTION: Record<PowerAction, 'power' | 'boot'> = {
  on: 'power',
  off: 'power',
  reset: 'power',
  pxe: 'boot',
  disk: 'boot',
  bios: 'boot',
};

const BANNER = ['Rocky Linux 9.6 (Blue Onyx)', 'Kernel 5.14.0-570.17.1.el9_6.x86_64 on x86_64', ''];

// The date and time as conman writes them, UTC: `2026-12-24 09:30:33`.
const dateOf = (at: number) => new Date(at).toISOString().slice(0, 19).replace('T', ' ');

// A line of a console: conman puts the date in front of each one, an empty one too.
const dated = (at: number, text: string) => `${dateOf(at)} ${text}`;

/**
 * The console of a host up since `at`: the notes conman writes when it opens the log and connects,
 * which have no date in front, then the banner and the prompt.
 */
export function initialConsole(name: string, at: number): string[] {
  return [
    '',
    `<ConMan> Console [${name}] log opened at ${dateOf(at)} UTC.`,
    '',
    `<ConMan> Console [${name}] connected to "ssh.exp" (pid 1106).`,
    ...[...BANNER, `${name} login: `].map((text) => dated(at, text)),
  ];
}

/**
 * Adds a line, dated `at`, to the console of a host, within the console cap. The bytes of the lines
 * the cap drops go to `consoleDropped`, so that the offsets of the log go on.
 */
export function consolePush(w: World, h: SimHost, text: string, at = w.now): void {
  h.console.push(dated(at, text));
  for (const line of h.console.splice(0, Math.max(0, h.console.length - w.caps.console))) {
    h.consoleDropped += new TextEncoder().encode(line).length + 1;
  }
}

/** The console of a host, read through the console JSON of the pack: the oldest line first. */
export function consoleOf(w: World, name: string): ConsoleLine[] {
  return fromConsole(consoleWire(host(w, name)));
}

function bootLines(h: SimHost): string[] {
  const hw = required(h.inv.hw, `the hardware group of ${h.inv.name}`);
  const vendor = hw.includes('dell')
    ? `Dell Inc. PowerEdge ${hw.split('_').pop()!.toUpperCase()}`
    : 'Supermicro AS-2125HS-TNR';
  const gpus = h.group.gpus > 0;
  return [
    `${vendor}: BIOS initialization`,
    'Initializing system memory: 256 GB ... OK',
    gpus
      ? 'PCIe: 4 × NVIDIA H100 80GB HBM3, 2 × Mellanox ConnectX-7 (NDR)'
      : 'PCIe: 1 × Mellanox ConnectX-7 (NDR), NVMe 3.84 TB',
    'Booting from NVMe: Rocky Linux',
    '',
    "Booting `Rocky Linux (5.14.0-570.17.1.el9_6.x86_64) 9.6 (Blue Onyx)'",
    '[    0.000000] Linux version 5.14.0-570.17.1.el9_6.x86_64 (mockbuild@iad1-prod-build001.bld.equ.rockylinux.org)',
    '[    0.000000] Command line: BOOT_IMAGE=(hd0,gpt2)/vmlinuz-5.14.0-570.17.1.el9_6.x86_64 root=/dev/mapper/rl-root ro console=ttyS1,115200',
    '[    2.418233] mlx5_core 0000:a1:00.0: firmware version: 28.43.1014',
    ...(gpus
      ? [
          '[    6.113420] NVRM: loading NVIDIA UNIX x86_64 Kernel Module',
          '[    7.902118] nvidia-modeset: Loading NVIDIA Kernel Mode Setting Driver',
        ]
      : []),
    '[   11.203311] systemd[1]: Detected architecture x86-64.',
    '[  OK  ] Reached target Network is Online.',
    '[  OK  ] Started OpenSSH server daemon.',
    ...(gpus ? ['[  OK  ] Started NVIDIA Persistence Daemon.'] : []),
    '[  OK  ] Started Slurm node daemon.',
    '',
    ...BANNER,
    `${h.inv.name} login: `,
  ];
}

/**
 * Writes the console of a boot, a line every 260 ms, the first one `delayMs` + 260 ms from now, and
 * ends with the login prompt. A host powered off meanwhile writes no more. Gives the time, in ms
 * from now, at which the host is up, and records it as the host's `upAt`.
 */
export function bootSequence(w: World, h: SimHost, delayMs: number): number {
  const lines = bootLines(h);
  lines.forEach((text, i) => {
    after(w, delayMs + (i + 1) * LINE_MS, () => {
      if (h.power.state === 'on') consolePush(w, h, text);
    });
  });
  const up = delayMs + lines.length * LINE_MS + SETTLE_MS;
  h.upAt = w.now + up;
  return up;
}

/** What bluebanquise-power says of a BMC that does not answer it. */
export const NO_BMC = 'could not discover Redfish system';

// What bluebanquise-power does to one host, and what it reports (`detail`): what it did, or that
// there was nothing to do, after the host's name in the result.
function apply(w: World, h: SimHost, action: PowerAction): { ok: boolean; detail: string } {
  if (h.power.state === 'bmc') return { ok: false, detail: NO_BMC };
  // The summary tells the state as the host is now, unless the worker is stuck: then it reads nothing.
  if (!w.packs.operation.frozen) w.packs.operation.asOf = w.now;
  if (action === 'pxe' || action === 'disk' || action === 'bios') {
    return { ok: true, detail: `next boot: ${action}` };
  }
  const was = h.power.state;
  if (action === 'off' && h.power.state !== 'off') {
    h.power = { state: 'off', detail: '' };
    if (h.slurm !== null) loseNode(w, h);
  } else if (action === 'reset' || (action === 'on' && h.power.state !== 'on')) {
    if (h.slurm !== null) killJobs(w, h);
    h.power = { state: 'on', detail: '' };
    const up = bootSequence(w, h, 0);
    // Slurm sees the node again when it has booted, unless something powered it off meanwhile or
    // its slurmd fails.
    if (h.slurm !== null) {
      after(w, up, () => {
        if (h.power.state === 'on') restoreNode(w, h);
      });
    }
  }
  if (action === 'reset') return { ok: true, detail: 'reset' };
  return { ok: true, detail: was === action ? `already ${action}` : `powered ${action}` };
}

/**
 * Power, or the device of the next boot, of hosts, by `user`: a job of the Operation pack, 16 hosts
 * every 1.3 s, and its AUDIT line (`power.<action>`, `boot.<device>`). Throws, and changes nothing,
 * for an unknown action, user or host, and an empty set. Throws, after writing the AUDIT line of a
 * refused request, for a host a running job of the pack holds. A BMC that does not answer fails
 * its host.
 */
export function power(w: World, hosts: string[], action: PowerAction, user: string) {
  if (!POWER_ACTIONS.includes(action)) {
    throw new Error(`action must be one of: ${POWER_ACTIONS.join(', ')}`);
  }
  if (user.trim() === '') throw new Error('An action needs a user.');
  if (hosts.length === 0) throw new Error('An action needs a host.');
  for (const name of hosts) host(w, name);
  const list = [...new Set(hosts)];
  const auditAction = `${PACK_ACTION[action]}.${action}`;
  refuseIfBusy(w, 'operation', auditAction, list, user);
  const job = startJob(w, {
    pack: 'operation',
    action: `${PACK_ACTION[action]} ${action}`,
    hosts: list,
    by: user,
    stepMs: BATCH_MS,
    parallel: PARALLEL,
    perHost: (h) => apply(w, h, action),
  });
  audit(w, {
    user,
    pack: 'operation',
    action: auditAction,
    hosts: list,
    result: 'ok',
    message: `Job ${job.id}`,
  });
  return job;
}
