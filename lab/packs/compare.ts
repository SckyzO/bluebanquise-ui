// Compares what the real pack and the lab gave in the same case. The two sides hold different hosts
// at different times: most fields are compared by their kind, and by their value what the case
// controls and what the packs write themselves (section 5 of the spec).
import type { Part, Seen } from './seen.ts';

export interface Difference {
  case: string;
  part: Part;
  /** `status`, `headers.allow`, `body.probes.failed`. */
  path: string;
  real: string;
  lab: string;
}

/** The fields compared by value, a text without its host, job ids and times. */
const BY_VALUE = new Set([
  'latched',
  'maintenance',
  'active',
  'ssh',
  'error',
  'exit_code',
  'state',
  'kind',
  'by',
  'reason',
  'action',
  'result',
  'user',
  'pack',
  'message',
  'text',
  'failed',
  'findings',
  'url',
  'hosts',
  'detail',
  'ok',
  'parameter',
  'power',
  'reset',
  'slurm_state',
  'drained',
  // From the inventory. `sorted` is what the federator's cases add to its list.
  'group',
  'groups',
  'interface',
  'ip4',
  'network',
  'sorted',
]);
/** The fields with an entry per host, in a list or a map: only that of the case's host is compared. */
const PER_HOST = new Set(['hosts', 'results']);
/** The fields about the whole cluster: everything under them depends on hosts the case does not control. */
const WHOLE_CLUSTER = new Set(['cluster', 'counts']);

const TIME = '\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d+)?';
const TIME_Z = new RegExp(`^${TIME}Z$`);
const TIME_OFFSET = new RegExp(`^${TIME}[+-]\\d{2}:\\d{2}$`);
const TIMES = new RegExp(`${TIME}(?:Z|[+-]\\d{2}:\\d{2})`, 'g');
const UUIDS = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g;

type Rule = 'value' | 'kind';
type Fields = Record<string, unknown>;

const isObject = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** `host` is a name of the cases, letters and digits only. */
function withoutHost(text: string, host: string): string {
  return text.replace(new RegExp(`(?<![\\w-])${host}(?![\\w-])`, 'g'), '<host>');
}

function kindOf(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length === 0 ? 'empty list' : 'list';
  if (typeof value !== 'string') return typeof value;
  if (value === '') return 'empty string';
  if (TIME_Z.test(value)) return 'ISO time with Z';
  return TIME_OFFSET.test(value) ? 'ISO time with an offset' : 'string';
}

/** What a difference shows of one side, and what two sides must share. */
function textOf(value: unknown, rule: Rule, host: string): string {
  if (rule === 'kind' || value === undefined || typeof value === 'object') return kindOf(value);
  if (typeof value !== 'string') return JSON.stringify(value);
  return JSON.stringify(withoutHost(value, host).replace(UUIDS, '<job>').replace(TIMES, '<time>'));
}

/** Of a list of hosts or a map of them, the entry of one host, under the key `<host>`. */
function onlyHost(hosts: unknown, host: string): unknown {
  const entry = Array.isArray(hosts)
    ? hosts.find((one) => isObject(one) && one.host === host)
    : isObject(hosts)
      ? hosts[host]
      : undefined;
  if (typeof hosts !== 'object' || hosts === null) return hosts;
  return entry === undefined ? {} : { '<host>': entry };
}

export function compare(real: Seen, lab: Seen): Difference[] {
  const found: Difference[] = [];
  const add = (path: string, a: string, b: string) => {
    if (a !== b) found.push({ case: real.case, part: real.part, path, real: a, lab: b });
  };

  const ruleOf = (field: string): Rule =>
    real.part === 'series' || BY_VALUE.has(field) || (field === 'job' && real.part === 'audit')
      ? 'value'
      : 'kind';

  /** An event that only one side has is shown with its kind. */
  const shown = (value: unknown, rule: Rule, host: string): string =>
    real.part === 'events' && isObject(value) && typeof value.kind === 'string'
      ? `${value.kind} event`
      : textOf(value, rule, host);

  /** `field` is the name of the closest field: the entries of a list follow its rule. */
  const walk = (path: string, field: string, a: unknown, b: unknown, wholeCluster: boolean) => {
    if (PER_HOST.has(field)) {
      // onlyHost gives a list and a map the same form: a side that changed from one to the other
      // would pass.
      if ([a, b].every((hosts) => typeof hosts === 'object' && hosts !== null)) {
        if (Array.isArray(a) !== Array.isArray(b)) {
          add(path, kindOf(a), kindOf(b));
          return;
        }
      }
      a = onlyHost(a, real.host);
      b = onlyHost(b, lab.host);
    }
    if (isObject(a) && isObject(b)) {
      for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
        walk(`${path}.${key}`, key, a[key], b[key], wholeCluster || WHOLE_CLUSTER.has(key));
      }
    } else if (Array.isArray(a) && Array.isArray(b)) {
      for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
        walk(`${path}.${i}`, field, a[i], b[i], wholeCluster);
      }
    } else {
      const rule = wholeCluster ? 'kind' : ruleOf(field);
      add(path, shown(a, rule, real.host), shown(b, rule, lab.host));
    }
  };

  add('status', String(real.status), String(lab.status));
  const names = new Set([...Object.keys(real.headers ?? {}), ...Object.keys(lab.headers ?? {})]);
  for (const name of [...names].sort()) {
    add(`headers.${name}`, headerText(name, real), headerText(name, lab));
  }
  const pages = [real, lab].map(isPage);
  if (pages.some(Boolean)) {
    const [a, b] = [real, lab].map((side, i) => (pages[i] ? 'HTML' : kindOf(side.body)));
    add('body', a, b);
  } else {
    walk('body', '', real.body, lab.body, false);
  }
  return found;
}

function headerText(name: string, seen: Seen): string {
  const value = seen.headers?.[name];
  if (value === undefined) return 'missing';
  if (name === 'allow') return JSON.stringify(value.split(/,\s*/).sort().join(', '));
  if (name === 'location') return JSON.stringify(new URL(value, 'http://side').pathname);
  return JSON.stringify(value);
}

const isPage = (seen: Seen): boolean =>
  seen.body !== undefined && (seen.headers?.['content-type'] ?? '').startsWith('text/html');

/** The exporter's series of one host: the name and the labels, `host` replaced, and the value. */
export function parseSeries(text: string, host: string): Record<string, string> {
  const series: Record<string, string> = {};
  for (const line of text.split('\n')) {
    if (line.startsWith('#') || !line.includes(`host="${host}"`)) continue;
    const end = line.lastIndexOf(' ');
    const value = line.slice(end + 1);
    // A 0 or a 1 is a state. Any other value is a time.
    series[line.slice(0, end).replace(`host="${host}"`, 'host="<host>"')] =
      value === '0' || value === '1' ? value : 'number';
  }
  return series;
}
