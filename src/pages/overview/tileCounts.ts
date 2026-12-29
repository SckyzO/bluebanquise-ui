// What the tiles of the Overview count, and when a count turns red.
import { countText } from '../../data/clusterSize';
import type { Host } from '../../data/model';
import { isNodeDown, isWhole, unitsOf, type Unit } from '../../data/units';
import { countSlurm } from '../slurm/stats';

/** When the nodes that are down turn a tile red: the site's own settings. */
export interface RedRule {
  /** From this share of them, in percent. */
  percent: number;
  /** As soon as a whole rack is. */
  rack: boolean;
  /** The share of a rack, in percent, above which it is whole. */
  whole: number;
}

/** The most names that a line says before "and 2 more". */
const NAMED = 3;

/** Whether `n` of `total` are `percent` of them or more. Whole numbers: no rounding decides. */
export const reachesPercent = (n: number, total: number, percent: number): boolean =>
  total > 0 && n * 100 >= percent * total;

/** The racks and the slices that are out as a whole; none while one host alone is. */
function wholeUnits(
  hosts: readonly Host[],
  isOut: (host: Host) => boolean,
  outs: number,
  rule: RedRule
): Unit[] {
  if (!rule.rack || outs < 2) return [];
  return unitsOf(hosts).filter((unit) =>
    isWhole(unit.hosts.filter(isOut).length, unit.hosts.length, rule.whole)
  );
}

/** "rack r05 is", "racks r05, r06 and c[1313-1344] are", "racks r05, r06, r07 and 2 more are". */
function subjectOf(units: readonly Unit[]): string {
  const named = units.slice(0, NAMED);
  const names = (kind: Unit['kind']) => named.filter((u) => u.kind === kind).map((u) => u.name);
  const racks = names('rack');
  const more = units.length - named.length;
  const parts = [
    racks.length === 0 ? '' : `${racks.length === 1 ? 'rack' : 'racks'} ${racks.join(', ')}`,
    names('slice').join(', '),
    more === 0 ? '' : `${more} more`,
  ].filter((part) => part !== '');
  const last = parts.pop()!;
  const subject = parts.length === 0 ? last : `${parts.join(', ')} and ${last}`;
  return `${subject} ${units.length === 1 ? 'is' : 'are'}`;
}

/**
 * A whole rack, or a share of the cluster: never for a host alone, which is 6 % of a cluster of 16.
 */
const isRed = (outs: number, total: number, units: readonly Unit[], rule: RedRule): boolean =>
  units.length > 0 || (outs > 1 && reachesPercent(outs, total, rule.percent));

export interface ComputeCounts {
  total: number;
  production: number;
  /** The nodes in production are those with a job, and the idle ones. */
  working: number;
  idle: number;
  /** The others. */
  drained: number;
  resuming: number;
  down: number;
  /** "rack r05 is down", "6 out of production", "all in production" */
  line: string;
  red: boolean;
}

/** The nodes of Slurm. `hosts` are all those of the cluster: a rack counts each of its own. */
export function computeOf(hosts: readonly Host[], rule: RedRule): ComputeCounts {
  const nodes = hosts.filter((h) => h.slurm !== null);
  const counts = countSlurm(nodes);
  const down = nodes.filter(isNodeDown).length;
  const units = wholeUnits(hosts, isNodeDown, down, rule);
  const working = counts.mix + counts.alloc;
  const production = working + counts.idle;
  const out = nodes.length - production;
  return {
    total: nodes.length,
    production,
    working,
    idle: counts.idle,
    drained: counts.drain + counts.down - down,
    resuming: counts.resuming,
    down,
    line:
      units.length > 0
        ? `${subjectOf(units)} down`
        : out > 0
          ? `${countText(out)} out of production`
          : 'all in production',
    red: isRed(down, nodes.length, units, rule),
  };
}

export interface InfrastructureCounts {
  total: number;
  ok: number;
  error: number;
  maintenance: number;
  unknown: number;
  /** "io07 in error (fn_storage)", "3 in error: io07, login3, svc4", "all OK" */
  line: string;
  red: boolean;
  /** Those that are not OK, by name. */
  notOk: string[];
}

function errorsLine(errors: readonly Host[], units: readonly Unit[], short: boolean): string {
  if (errors.length === 1) {
    const [{ name, group }] = errors as [Host];
    return `${name} in error${short ? '' : ` (${group})`}`;
  }
  const count = `${countText(errors.length)} in error`;
  if (units.length > 0) return `${subjectOf(units)} in error. ${count}`;
  const names = errors.slice(0, NAMED).map((h) => h.name);
  const more = errors.length - names.length;
  return `${count}: ${names.join(', ')}${more === 0 ? '' : ` and ${countText(more)} more`}`;
}

/**
 * The hosts that Slurm does not know, red from the first in error. On a site without Slurm
 * (`slurm` false) nothing tells the compute nodes from the others: it takes every host, and `rule`.
 * `short`: the line without the group, for a phone.
 */
export function infrastructureOf(
  hosts: readonly Host[],
  slurm: boolean,
  rule: RedRule,
  short = false
): InfrastructureCounts {
  const counted = slurm ? hosts.filter((h) => h.slurm === null) : hosts;
  const notOk = counted.filter((h) => h.fed !== 'ok');
  const inError = (h: Host) => h.fed === 'error';
  const errors = notOk.filter(inError);
  const units = slurm ? [] : wholeUnits(counted, inError, errors.length, rule);
  const maintenance = notOk.filter((h) => h.fed === 'maintenance').length;
  const unknown = notOk.length - errors.length - maintenance;
  const others = [
    ...(maintenance > 0 ? [`${countText(maintenance)} in maintenance`] : []),
    ...(unknown > 0 ? [`${countText(unknown)} in an unknown state`] : []),
  ].join(', ');
  // The number counts them all: an error does not hide why the others are not OK.
  const parts = [errors.length === 0 ? '' : errorsLine(errors, units, short), others].filter(
    (part) => part !== ''
  );
  return {
    total: counted.length,
    ok: counted.length - notOk.length,
    error: errors.length,
    maintenance,
    unknown,
    line: parts.join('. ') || 'all OK',
    red: slurm ? errors.length > 0 : isRed(errors.length, counted.length, units, rule),
    notOk: notOk.map((h) => h.name),
  };
}
