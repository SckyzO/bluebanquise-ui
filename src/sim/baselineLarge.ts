// The state the large cluster starts from: the day of the medium one, and what 10,000 hosts add to
// it. Hundreds of nodes are out of production, for a handful of reasons.
import { expand } from '../data/nodeset';
import { HOUR } from '../data/validate';
import { startDay } from './baseline';
import { drain, latch, latchPower, maintenance } from './baselineParts';
import { NO_BMC } from './operation';
import { host, type World } from './world';

const MINUTE = 60e3;

const c = (num: number) => `c${String(num).padStart(4, '0')}`;

const PEOPLE = ['jdoe', 'mlefevre', 'alice', 'akim'];

const DRAINS: readonly [why: string, nodes: number][] = [
  ['DIMM ECC errors, RMA open', 46],
  ['IB link flapping, cable to change', 27],
  ['NVMe wear out', 14],
  ['Waiting for a mainboard', 22],
  ['Bench after repair', 11],
  ['Fan fault', 9],
  ['Firmware mismatch', 18],
];

const FAILED_PROBES: readonly [probe: string, output: string, nodes: number][] = [
  ['ssh_check_ram_ecc_errors', 'EDAC MC0: 214 CE on DIMM_B2', 19],
  ['ssh_check_ib_errors', 'mlx5_0/1: symbol_error 88213', 16],
  ['ssh_check_dmesg_errors', 'nvme nvme0: I/O 12 QID 4 timeout, aborting', 11],
  ['ssh_check_fs_usage', '/ is 97% full', 23],
];

// The racks of their own, below and in the plan, and the nodes of the medium cluster's day: no node
// is out for two reasons.
const NO_POWER = expand('c[0033-0064]');
const COOLING = expand('c[6401-6464]');
const NEW_RACK = expand('c[8929-8960]');
const PLANNED = { from: 1313, to: 1344, reason: 'rack r302 firmware' };
const TAKEN = [
  ...NO_POWER,
  ...COOLING,
  ...NEW_RACK,
  ...expand(`c[${PLANNED.from}-${PLANNED.to}]`),
  ...[17, 88, 98, 122, 145, 211, 212, 301, 302, 303, 330].map(c),
  'g013',
  'g042',
];

// A number from 0 to 1 for each `i`, always the same: this state draws nothing from the seed.
function hash(i: number): number {
  let x = Math.imul(i + 1, 0x9e3779b1);
  x ^= x >>> 15;
  x = Math.imul(x, 0x2c1b3c6d);
  x ^= x >>> 13;
  return (x >>> 0) / 2 ** 32;
}

// Puts the nodes out of production, and gives the time the alerts of each fire: a minute after.
function outOfProduction(w: World, now: number): ReadonlyMap<string, number> {
  const fired = new Map<string, number>();
  const taken = new Set(TAKEN);
  let k = 0;
  const take = (nodes: number, name = c, last = 8960): string[] => {
    const names: string[] = [];
    while (names.length < nodes) {
      const node = name(1 + Math.floor(hash(k++) * last));
      if (taken.has(node)) continue;
      taken.add(node);
      names.push(node);
    }
    return names;
  };
  /** A whole number of hours ago, `least` at least, out of `span`. */
  const hoursAgo = (least: number, span: number, i: number) =>
    now - (least + Math.floor(hash(k + i) * span)) * HOUR;

  DRAINS.forEach(([why, nodes], kind) => {
    const by = PEOPLE[kind % PEOPLE.length];
    take(nodes).forEach((name, i) => drain(w, name, `[${by}] ${why}`, hoursAgo(4, 400, i)));
  });
  take(12, (num) => `g${String(num).padStart(3, '0')}`, 640).forEach((name, i) => {
    const why = i % 2 === 1 ? 'Xid 79, GPU to change' : 'NVLink errors';
    drain(w, name, `[mlefevre] ${why}`, now - (10 + i * 9) * HOUR);
  });

  // Slurm lost these in the last two days: most have no power, the slurmd of the others failed.
  take(58).forEach((name, i) => {
    const at = hoursAgo(1, 48, i);
    if (hash(k + 100 + i) < 0.6) latchPower(w, name, { state: 'off', detail: '' }, at);
    else latch(w, name, { ssh_check_services: 'slurmd inactive (failed), sshd active' }, at);
    Object.assign(host(w, name).slurm!, { down: true, reason: 'Not responding', reasonAt: at });
    fired.set(name, at + MINUTE);
  });
  for (const [probe, output, nodes] of FAILED_PROBES) {
    take(nodes).forEach((name, i) => {
      const at = hoursAgo(1, 30, i);
      latch(w, name, { [probe]: output }, at);
      drain(w, name, `supervision: ${probe}`, at + 2000);
      fired.set(name, at + MINUTE);
    });
  }
  take(34).forEach((name, i) => {
    const at = hoursAgo(2, 60, i);
    latchPower(w, name, { state: 'bmc', detail: NO_BMC }, at);
    fired.set(name, at + MINUTE);
  });

  const repair = (name: string, why: string, by: string, since: number) => {
    maintenance(w, name, why, by, since);
    drain(w, name, `[${by}] ${why}`, since);
  };
  for (const name of COOLING) repair(name, 'CDU 6 replacement', 'alice', now - 26 * HOUR);
  take(21).forEach((name, i) => {
    repair(name, 'Mainboard swap', PEOPLE[i % PEOPLE.length], now - (2 + i) * HOUR);
  });

  // The whole of r202. Slurm gives a node up after two minutes.
  const lost = now - 40 * MINUTE;
  for (const name of NO_POWER) {
    latchPower(w, name, { state: 'bmc', detail: NO_BMC, lost: true }, lost);
    const reasonAt = lost + 2 * MINUTE;
    Object.assign(host(w, name).slurm!, { down: true, reason: 'Not responding', reasonAt });
    fired.set(name, lost + MINUTE);
  }
  for (const name of NEW_RACK) host(w, name).sup.probed = false;
  return fired;
}

/** Puts a new world in the state the large cluster starts from. */
export const baselineLarge = (w: World, now: number): void =>
  startDay(w, now, { c, firmware: PLANNED, drainedLong: 225, others: outOfProduction });
