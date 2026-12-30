// Which host an alert or a series is about, by its labels and the site's settings.
import type { Config } from '../config';
import { escapeRegex } from './logQuery';
import type { AlertMatcher } from './matchers';

/** How the labels of a site name a host. */
export type HostRules = Pick<Config['hosts'], 'labels' | 'bmcName'>;
/** The same, and the alerts the site leaves out or takes for the whole cluster. */
export type AlertRules = HostRules & Pick<Config['alerts'], 'ignore' | 'clusterWide'>;

export const DEFAULT_ALERT_RULES: AlertRules = {
  labels: ['host', 'node'],
  bmcName: '{host}-bmc',
  ignore: null,
  clusterWide: [],
};

// `instance` names a machine and its port, and the machine can be a BMC.
const INSTANCE = 'instance';

/** The label that says which host it is about, as `hostOf` picks it: 'node', 'instance'. null for none. */
export function hostLabelOf(labels: Record<string, string>, rules: HostRules): string | null {
  // An empty label is an absent one, as in Prometheus.
  const present = (name: string) => Object.hasOwn(labels, name) && labels[name] !== '';
  return [...rules.labels, INSTANCE].find(present) ?? null;
}

/** What `bmcName` puts before and after the host's name. */
const aroundHost = ({ bmcName }: HostRules) => bmcName.split('{host}') as [string, string];

/**
 * `c017:9100` and `[fd00::1]:9100` without their port. An IPv6 address with no brackets has none to
 * take off.
 */
const withoutPort = (instance: string) => instance.replace(/^(\[.*\]|[^:]*):\d+$/, '$1');

/**
 * The name that `label` gives, as Supervision's probe on a query reads it: an `instance` without its
 * port. A BMC keeps its own name, which is no host's.
 */
export const nameIn = (labels: Record<string, string>, label: string): string =>
  label === INSTANCE ? withoutPort(labels[label] ?? '') : (labels[label] ?? '');

/** The host whose BMC has this name, or null when it does not read as a BMC's. */
function hostOfBmc(name: string, rules: HostRules): string | null {
  const [before, after] = aroundHost(rules);
  const host = name.slice(before.length, name.length - after.length);
  return host !== '' && name === `${before}${host}${after}` ? host : null;
}

/** `known` is the inventory's names, or null while it has not answered. */
export function hostOf(
  labels: Record<string, string>,
  rules: HostRules,
  known: { has(name: string): boolean } | null
): string | null {
  const label = hostLabelOf(labels, rules);
  if (label === null) return null;
  const isHost = (name: string) => known === null || known.has(name);
  if (label !== INSTANCE) return isHost(labels[label]) ? labels[label] : null;
  const name = withoutPort(labels[INSTANCE]);
  if (name === '') return null;
  // A host of the inventory is itself, even with a name that reads as a BMC's.
  if (known?.has(name)) return name;
  const host = hostOfBmc(name, rules) ?? name;
  return isHost(host) ? host : null;
}

/**
 * Every value of `instance` a host can have, as a PromQL regex: `c017(-bmc)?(:[0-9]+)?`. When the
 * inventory also has a host named as this one's BMC, `x-bmc` next to `x`, the regex of `x` matches
 * it too, though `hostOf` reads it as itself: accepted.
 */
export function instancePattern(host: string, rules: HostRules): string {
  const [before, after] = aroundHost(rules).map(escapeRegex);
  const name = escapeRegex(host);
  const port = '(:[0-9]+)?';
  if (before !== '') return `(${name}|${before}${name}${after})${port}`;
  return `${name}${after === '' ? '' : `(${after})?`}${port}`;
}

/** What picks the series and the alerts that name a host in `label`. Every matcher holds. */
export interface HostBranch {
  label: string;
  matchers: AlertMatcher[];
}

/**
 * What picks a host: a branch for each label that can name it, in the order `hostOf` reads them.
 * Each one leaves out what a label before its own names, as `hostOf` does: `host="c017"` with
 * `instance="mg1:9290"` is c017's, not mg1's. An empty matcher holds for an absent label.
 */
export function hostBranches(host: string, rules: HostRules): HostBranch[] {
  const labels = [...new Set([...rules.labels, INSTANCE])];
  return labels.map((label, i) => ({
    label,
    matchers: [
      ...labels.slice(0, i).map((name): AlertMatcher => ({ name, op: '=', value: '' })),
      label === INSTANCE
        ? { name: label, op: '=~', value: instancePattern(host, rules) }
        : { name: label, op: '=', value: host },
    ],
  }));
}
