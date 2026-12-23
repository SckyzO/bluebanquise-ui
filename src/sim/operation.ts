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
const SETTLE_MS = 400;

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

/** The console of a host that has been up for a while: the conman note, the banner, the prompt. */
export function initialConsole(name: string): string[] {
  return [
    `[conman] console of ${name} (${name}-bmc, IPMI SOL), read only, following`,
    ...BANNER,
    `${name} login: `,
  ];
}

/** Adds a line to the console of a host, within the console cap. */
export function consolePush(w: World, h: SimHost, text: string): void {
  h.console.push(text);
  if (h.console.length > w.caps.console) h.console.splice(0, h.console.length - w.caps.console);
}

/** The console of a host, read through the console JSON of the pack: the oldest line first. */
export function consoleOf(w: World, name: string): ConsoleLine[] {
  return fromConsole(consoleWire(host(w, name)));
}

function bootLines(h: SimHost, reason: 'on' | 'reset'): string[] {
  const hw = required(h.inv.hw, `the hardware group of ${h.inv.name}`);
  const vendor = hw.includes('dell')
    ? `Dell Inc. PowerEdge ${hw.split('_').pop()!.toUpperCase()}`
    : 'Supermicro AS-2125HS-TNR';
  const gpus = h.group.gpus > 0;
  return [
    '',
    `[conman] power ${reason} through bluebanquise-power`,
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
export function bootSequence(
  w: World,
  h: SimHost,
  delayMs: number,
  reason: 'on' | 'reset' = 'on'
): number {
  const lines = bootLines(h, reason);
  lines.forEach((text, i) => {
    after(w, delayMs + (i + 1) * LINE_MS, () => {
      if (h.power.state === 'on') consolePush(w, h, text);
    });
  });
  const up = delayMs + lines.length * LINE_MS + SETTLE_MS;
  h.upAt = w.now + up;
  return up;
}

// The device of the next boot, as the result says it.
const BOOT_DEVICES: Record<'pxe' | 'disk' | 'bios', string> = {
  pxe: 'the network (PXE)',
  disk: 'the disk',
  bios: 'the BIOS setup',
};

// What bluebanquise-power does to one host, and what it reports (`detail`): what it did, or that
// there was nothing to do, after the host's name in the result.
function apply(w: World, h: SimHost, action: PowerAction): { ok: boolean; detail: string } {
  if (h.power.state === 'bmc') return { ok: false, detail: 'BMC error: no answer' };
  // The summary tells the state as the host is now, unless the worker is stuck: then it reads nothing.
  if (!w.packs.operation.frozen) w.packs.operation.asOf = w.now;
  if (action === 'pxe' || action === 'disk' || action === 'bios') {
    return { ok: true, detail: `next boot set to ${BOOT_DEVICES[action]}` };
  }
  const was = h.power.state;
  if (action === 'off' && h.power.state !== 'off') {
    h.power = { state: 'off', detail: '' };
    if (h.slurm !== null) loseNode(w, h);
    consolePush(w, h, '[conman] power off through bluebanquise-power');
  } else if (action === 'reset' || (action === 'on' && h.power.state !== 'on')) {
    if (h.slurm !== null) killJobs(w, h);
    h.power = { state: 'on', detail: '' };
    const up = bootSequence(w, h, 0, action === 'reset' ? 'reset' : 'on');
    // Slurm sees the node again when it has booted, unless something powered it off meanwhile or
    // its slurmd fails.
    if (h.slurm !== null) {
      after(w, up, () => {
        if (h.power.state === 'on') restoreNode(w, h);
      });
    }
  }
  if (action === 'reset') return { ok: true, detail: 'reset sent, booting' };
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
