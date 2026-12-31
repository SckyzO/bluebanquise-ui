// One probe, once, on one host, with the arguments of whoever asks. It leaves no trace: no event, no
// action, no pass, no job of the world, and nothing drawn from its randomness.
import { ON_QUERY, PACK_SCRIPTS } from '../data/checks';
import { NOT_A_PROBE } from '../data/normalize/supervision';
import { hostArgsError, queryOfArgs } from '../data/probeLines';
import { runsOverSsh } from '../data/rules';
import type { SupervisionProbeResult } from '../data/wire';
import type { SimProbe } from './checks';
import { gpuSample } from './metrics';
import { powered } from './power';
import { DemoQueryError } from './promEval';
import { supervisionProbes } from './serialize/supervision';
import { findingOf, GPU_MAX, SSH_FAILED } from './supervision';
import { after, host, type SimHost, type World } from './world';

/** A test that Supervision does not start, with the status its API answers and why. */
export class TestRefused extends Error {
  override name = 'TestRefused';
  constructor(
    readonly status: 400 | 409,
    message: string
  ) {
    super(message);
  }
}

type Found = { exitCode: number; output: string };
const passed = (text: string): Found => ({ exitCode: 0, output: `OK: ${text}` });
const failed = (text: string): Found => ({ exitCode: 2, output: `CRITICAL: ${text}` });
const notChecked = (output: string): Found => ({ exitCode: 3, output });
/** For arguments that the script cannot read. */
const usage = (line: string): Found => ({ exitCode: 2, output: `Usage: ${line}` });

const usageOf = (name: string): Found => {
  const args = PACK_SCRIPTS.find((s) => s.name === name)?.usage;
  return usage(args ? `${name} ${args}` : name);
};

/** What a script reads: the host, its arguments split at the spaces, and what a pass finds of it. */
type Asked = {
  w: World;
  h: SimHost;
  args: string[];
  /** The text of the fault that a pass finds, null when it finds none. */
  fault: string | null;
};

const LEVELS = ['emerg', 'alert', 'crit', 'err', 'warn', 'notice', 'info', 'debug'];
/** The levels at which the kernel log holds the error of a host that has one. */
const LOGGED_AT = ['crit', 'err'];

/** The levels that `err`, `err+` or `crit,err` name; null when one is unknown. */
function levelsOf(text: string): string[] | null {
  const all: string[] = [];
  for (const part of text.split(',')) {
    const at = LEVELS.indexOf(part.replace(/\+$/, ''));
    if (at === -1) return null;
    all.push(...(part.endsWith('+') ? LEVELS.slice(0, at + 1) : [LEVELS[at]!]));
  }
  return all;
}

function dmesg({ args: [level = 'err'], fault }: Asked): Found {
  const levels = levelsOf(level);
  if (levels === null) return failed(`dmesg: unknown level '${level}'`);
  const step = `Checking dmesg for messages with level: ${level}`;
  const found = fault !== null && LOGGED_AT.some((l) => levels.includes(l));
  const { exitCode, output } = found
    ? failed(`dmesg contains entries at level '${level}'`)
    : passed(`dmesg has no entry at level '${level}'`);
  const lines = found ? ['---- dmesg output start ----', fault, '---- dmesg output end ----'] : [];
  return { exitCode, output: [step, output, ...lines].join('\n') };
}

const SCRATCH = '/scratch';
const SCRATCH_SOURCE = '10.20.5.1@o2ib:/scratch';

/** How full the file system that holds `path` is, in percent. */
function usedOf({ h, w, fault }: Asked, path: string): number {
  const [, full, percent] = /^(\S+) is (\d+)% full$/.exec(fault ?? '') ?? [];
  // Without its mount, /scratch is a folder of the root file system.
  const isScratch = (path === SCRATCH || path.startsWith(`${SCRATCH}/`)) && !lostScratch(w, h);
  if (full !== undefined && !isScratch) return Number(percent);
  return isScratch ? 63 : 30 + (w.hosts.indexOf(h) % 20);
}

function fsUsage(asked: Asked): Found {
  const [path, max = ''] = asked.args;
  if (!path?.startsWith('/') || !/^\d+$/.test(max)) return usageOf('ssh_check_fs_usage');
  const used = usedOf(asked, path);
  const text = `${path} is ${used}% full, threshold ${max}%`;
  return used > Number(max) ? failed(text) : passed(text);
}

/**
 * Whether the host has lost /scratch: the third compute node has, until it boots again. No probe of
 * its groups looks at it, so nothing but a test says so.
 */
function lostScratch(w: World, h: SimHost): boolean {
  const third = w.hosts.filter(({ inv }) => inv.group === 'fn_compute')[2];
  return h === third && h.upAt <= w.runStart;
}

function fsMount({ w, h, args: [point, source] }: Asked): Found {
  if (point === undefined || source === undefined) return usageOf('ssh_check_fs_mount');
  if (point !== SCRATCH || lostScratch(w, h)) return failed(`${point} is NOT mounted`);
  return source === SCRATCH_SOURCE
    ? passed(`${point} is mounted from ${source}`)
    : failed(`${point} is mounted from ${SCRATCH_SOURCE}, not from ${source}`);
}

function services({ h, args: [list], fault }: Asked): Found {
  if (list === undefined) return usageOf('ssh_check_services');
  const own = String(h.checks.merged.probes.ssh_check_services?.value ?? '').split(',');
  const down = [...(fault ?? '').matchAll(/(\S+) inactive/g)].map(([, name]) => name!);
  const states = list.split(',').map((name) => {
    if (down.includes(name)) return `${name} inactive (failed)`;
    return own.includes(name) || name === 'sshd' ? `${name} active` : `${name} inactive (dead)`;
  });
  const text = states.join(', ');
  return states.some((s) => s.includes('inactive')) ? failed(text) : passed(text);
}

function gpus({ w, h, args: [max = String(GPU_MAX)], fault }: Asked): Found {
  if (h.group.gpus === 0) return failed('nvidia-smi: command not found');
  if (!/^\d+$/.test(max)) return usageOf('ssh_check_gpu_nvidia');
  if (fault !== null) return failed(fault);
  const i = w.metrics.index.get(h.inv.name)!;
  const hottest = Math.max(
    ...Array.from({ length: h.group.gpus }, (_, g) => gpuSample(h, i, g, w.now).temperature)
  );
  // They have none until the host has booted, which a pass takes for a pass.
  const text = Number.isNaN(hottest)
    ? 'no temperature yet'
    : `the hottest at ${Math.round(hottest)}C`;
  return passed(`${h.group.gpus} GPUs, ${text}, threshold ${max}C`);
}

/** For a script that takes no argument: what it says when it passes. */
const plain =
  (text: string) =>
  ({ fault }: Asked): Found =>
    fault === null ? passed(text) : failed(fault);

const SCRIPTS: Readonly<Record<string, (asked: Asked) => Found>> = {
  check_bmc: plain('the BMC answers, with no fault'),
  ssh_check_dmesg_errors: dmesg,
  ssh_check_fs_usage: fsUsage,
  ssh_check_fs_mount: fsMount,
  ssh_check_services: services,
  ssh_check_ib_errors: plain('no error on the InfiniBand counters'),
  ssh_check_mce_errors: plain('no machine check error in the kernel log'),
  ssh_check_ram_ecc_errors: plain('no memory ECC error'),
  ssh_check_gpu_nvidia: gpus,
  ssh_check_pcie_aer_errors: plain('no PCIe error in the kernel log'),
  ssh_check_disk_smart: plain('every disk reports good health'),
};

function onQuery(w: World, h: SimHost, args: string): Found {
  const question = queryOfArgs(args);
  if (question === null) return usage(`${ON_QUERY} '<query>' above|below <threshold>`);
  const probe: SimProbe = { id: ON_QUERY, args, viaSsh: false, onQuery: question };
  let finding: ReturnType<typeof findingOf>;
  try {
    finding = findingOf(w, h, probe, w.now);
  } catch (e) {
    if (e instanceof DemoQueryError) {
      return notChecked(`Prometheus refused the query: ${e.message}`);
    }
    throw e;
  }
  if (finding === null) return passed(`not ${question.side} the threshold ${question.threshold}`);
  return finding[0] === 'failed' ? failed(finding[1]) : notChecked(finding[1]);
}

function run(w: World, h: SimHost, probe: string, args: string): Found {
  if (probe === ON_QUERY) return onQuery(w, h, args);
  const finding = findingOf(w, h, { id: probe, args, viaSsh: runsOverSsh(probe) }, w.now);
  const words = args.split(' ').filter(Boolean);
  return SCRIPTS[probe]!({ w, h, args: words, fault: finding?.[1] ?? null });
}

/** A question to a BMC or to Prometheus that has no answer ends by itself after this time. */
const TIMEOUT_MS = 10_000;

/** How long the probe takes: less than a second, unless nobody answers it. */
function tookMs(w: World, h: SimHost, probe: string): number {
  const silent =
    (probe === ON_QUERY && w.prometheusDownAt !== null) ||
    (probe === 'check_bmc' && h.power.state === 'bmc');
  return silent ? TIMEOUT_MS : 600 - 100 * (w.hosts.indexOf(h) % 4);
}

/** Throws a `TestRefused` for a test that Supervision would not start. */
function check(h: SimHost, probe: string, args: string): void {
  const { name } = h.inv;
  if (probe === NOT_A_PROBE || !supervisionProbes().probes.some((p) => p.name === probe)) {
    throw new TestRefused(400, `No probe script is named "${probe}"`);
  }
  const error = runsOverSsh(probe) ? hostArgsError(args) : null;
  if (error !== null) throw new TestRefused(400, error);
  if (probe === 'check_bmc' && !h.checks.probes.some(({ id }) => id === probe)) {
    throw new TestRefused(409, `The configuration of ${name} has no access to its BMC`);
  }
}

/**
 * Runs one probe of the site on a host, in error or in maintenance too, and gives its result to
 * `done` once it ends, on the clock of the world: the fields of a probe in `probes.yml`. Throws, and
 * runs nothing, for an unknown host, and a `TestRefused` for a script that is not installed, for
 * arguments that it does not take, or for the BMC of a host that has no access to it.
 */
export function startProbeTest(
  w: World,
  name: string,
  { probe, args }: { probe: string; args: string },
  done: (result: SupervisionProbeResult) => void
): void {
  const h = host(w, name);
  check(h, probe, args);
  const took = tookMs(w, h, probe);
  after(w, took, () => {
    const ran = { args, duration: took / 1000 };
    if (runsOverSsh(probe) && !powered(h)) {
      done({ ...ran, exit_code: null, error: true, stdout: '', stderr: SSH_FAILED });
      return;
    }
    const { exitCode, output } = run(w, h, probe, args);
    const error = exitCode !== 0 && exitCode !== 3;
    done({ ...ran, exit_code: exitCode, error, stdout: output, stderr: '' });
  });
}
