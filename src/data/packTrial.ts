// What a script of the pack would do once it is a probe, from a run of it on a few hosts.
import type { ProbeTest } from './checks';
import { countText } from './clusterSize';
import { fold } from './nodeset';
import type { Reach } from './probeTargets';
import { drainOf, namedHosts, unseenDrain, type Verdict } from './trial';

/** A host of the trial: its result, or why it has none; neither while the probe runs there. */
export type Tried = { host: string; test: ProbeTest | null; error: string | null };

export type PackVerdict = Pick<Verdict, 'intent' | 'lines' | 'failing'> & {
  /** Every host that was checked fails, one at least: the others may well do the same. */
  allFail: boolean;
};

/** What the probe would do to the hosts where it fails, without what the trial did. */
function wouldStop(failing: string[], reach: Reach): string {
  const names = fold(failing);
  const { drained, unseen } = drainOf(failing, reach);
  if (drained !== null) {
    return `Once added, this probe would stop ${names} and Slurm would drain ${drained}.`;
  }
  const error = `Once added, this probe would put ${names} in error.`;
  return unseen ? `${error} ${unseenDrain(failing)}.` : error;
}

function failText(
  failing: string[],
  total: number,
  reach: Reach | null,
  untried: number | null,
  someUnknown: boolean
): string {
  const count = `${failing.length} of ${total} ${failing.length === 1 ? 'fails' : 'fail'}`;
  const nothing = 'The trial itself stopped nothing.';
  if (reach === null) {
    const first = total === 1 ? 'It fails' : `${count}: ${fold(failing)}`;
    const others = someUnknown ? ' BBUI cannot say how many others were not tried.' : '';
    return `${first}.${others} ${nothing}`;
  }
  return `${total === 1 ? 'It fails' : count}. ${wouldStop(failing, reach)}${untriedText(untried)} ${nothing}`;
}

function passText(total: number, untried: number | null): string {
  if (untried === 0) {
    const who = total === 1 ? 'It passes' : total === 2 ? 'Both pass' : `All ${total} pass`;
    return `${who}. Once added, this probe would stop no host.`;
  }
  return `${total === 1 ? 'It passes.' : `None of the ${total} fails.`}${untriedText(untried)}`;
}

/** The hosts the probe would run on and the trial left out; null when their number is not known. */
function untriedText(untried: number | null): string {
  return untried === null || untried === 0 ? '' : ` ${othersText(untried)}`;
}

/** How many of these hosts have no row in the trial. */
export function untriedOf(hosts: readonly string[], rows: readonly Tried[]): number {
  const tried = new Set(rows.map((row) => row.host));
  return hosts.filter((name) => !tried.has(name)).length;
}

/** Says that `count` hosts, one at least, were left out of the trial. */
export const othersText = (count: number): string =>
  count === 1 ? '1 other host was not tried.' : `The other ${countText(count)} were not tried.`;

/**
 * What the trial says, once each host has its result or a reason. `reach` holds the hosts that the
 * probe would run on, all of `rows` among them; null when BBUI does not know them.
 * `someUnknown` says that the probe goes on a group whose hosts BBUI does not know.
 */
export function packVerdict(
  rows: readonly Tried[],
  reach: Reach | null,
  someUnknown = false
): PackVerdict {
  const hostsOf = (part: (row: Tried) => boolean) => rows.filter(part).map((row) => row.host);
  const failing = hostsOf(({ test }) => test?.ok === false);
  const unchecked = hostsOf(({ test }) => test !== null && test.ok === null);
  const without = hostsOf(({ test }) => test === null);
  const checked = rows.length - unchecked.length - without.length;
  const untried = reach === null ? null : untriedOf(reach.hosts, rows);

  let first: string;
  if (checked === 0) first = 'The trial says nothing of this probe.';
  else if (failing.length > 0) first = failText(failing, rows.length, reach, untried, someUnknown);
  else if (checked === rows.length) {
    first = passText(checked, untried);
  } else if (checked === 1) first = `The one that was checked passes.${untriedText(untried)}`;
  else first = `None of the ${checked} that were checked fails.${untriedText(untried)}`;

  const lines = [first];
  if (unchecked.length > 0) lines.push(`Not checked on ${namedHosts(unchecked)}.`);
  if (without.length > 0) lines.push(`No result on ${namedHosts(without)}.`);
  const isSure = lines.length === 1 && failing.length === 0;
  return {
    intent: isSure ? 'success' : 'warning',
    lines,
    failing,
    allFail: checked > 0 && failing.length === checked,
  };
}
