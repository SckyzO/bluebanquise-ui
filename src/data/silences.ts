// Silences on nodes: the host matcher BBUI writes for a node list, and the nodes a silence is on,
// read as Alertmanager reads its matchers. A host regex is read with string operations alone, never
// through a regex engine: anyone with Alertmanager access writes it, and a pattern such as `(a+)+$`
// would hang every page that reads it.
import type { Silence } from './model';
import type { AmSilenceV2 } from './wire';

/**
 * Alertmanager has no end at a maintenance's end: a silence "until the maintenance ends" gets an
 * `endsAt` this far ahead, a safety expiry for a maintenance that never ends, and BBUI's store
 * expires it once none of its nodes is in maintenance.
 */
export const SILENCE_UNTIL_MAINTENANCE_MS = 7 * 24 * 3600e3;

/**
 * A silence as BBUI gives it to who reads no text: what is silenced and until when. No comment, no
 * author and no annotation, nor any field that BBUI does not know. BBUI's server imports this too.
 */
export const unsignedSilence = (s: AmSilenceV2): AmSilenceV2 => ({
  id: s.id,
  status: { state: s.status.state },
  updatedAt: s.updatedAt,
  matchers: s.matchers.map(({ name, value, isRegex, isEqual }) => ({
    name,
    value,
    isRegex,
    isEqual,
  })),
  startsAt: s.startsAt,
  endsAt: s.endsAt,
});

type Matcher = Silence['matchers'][number];

// The characters a regex reads as more than themselves: a host name holding one is escaped.
const SPECIAL = new Set('.*+?^${}()|[]\\');
const escape = (name: string) => [...name].map((c) => (SPECIAL.has(c) ? `\\${c}` : c)).join('');

/**
 * The host matcher of a silence on these hosts: `host="c301"` for one, `host=~"c301|c302"` for
 * several, each name escaped, so the regex holds these names and nothing else. Throws for none.
 */
export function hostMatcher(hosts: readonly string[]): Matcher {
  if (hosts.length === 0) throw new Error('A host matcher needs a host.');
  return hosts.length === 1
    ? { name: 'host', value: hosts[0], isRegex: false, isEqual: true }
    : { name: 'host', value: hosts.map(escape).join('|'), isRegex: true, isEqual: true };
}

// The two shapes of a host regex this file reads: the list BBUI writes (`c301|c302`, a name
// escaped as `login\.a`), or a literal prefix followed by `.*` (`c0.*`). Alertmanager anchors a
// regex, so a name holds that host whole: `c30` is not c301. null for any other regex.
function readHostRegex(value: string): ((host: string) => boolean) | null {
  const names: string[] = [];
  let name = '';
  for (let i = 0; i < value.length; i++) {
    const c = value[i];
    if (c === '\\') {
      const next = value[i + 1];
      // `\d`, `\b` or a trailing backslash: not a literal character.
      if (next === undefined || !SPECIAL.has(next)) return null;
      name += next;
      i++;
    } else if (c === '|') {
      names.push(name);
      name = '';
    } else if (c === '.' && value[i + 1] === '*' && i + 2 === value.length && names.length === 0) {
      const prefix = name;
      return (host) => host.startsWith(prefix);
    } else if (SPECIAL.has(c)) {
      return null;
    } else {
      name += c;
    }
  }
  names.push(name);
  const listed = new Set(names);
  return (host) => listed.has(host);
}

// A matcher as a test on a host name; null for a host regex of another shape.
function testOf(m: Matcher): ((host: string) => boolean) | null {
  const holds = m.isRegex ? readHostRegex(m.value) : (host: string) => host === m.value;
  return holds === null ? null : (host) => holds(host) === m.isEqual;
}

/**
 * The hosts among `hosts` that the silence's host matchers hold, whatever its state. A silence names
 * nodes with `=` or `=~`: with neither, it is on no node, however much it mutes. Every host matcher
 * holds, as in Alertmanager, so a `!=` or a `!~` beside them takes its hosts out. A host regex that
 * is neither a list of names nor a prefix followed by `.*`, negated or not, puts the silence on no
 * node.
 */
export function hostsOf(s: Silence, hosts: readonly string[]): string[] {
  const matchers = s.matchers.filter((m) => m.name === 'host');
  if (!matchers.some((m) => m.isEqual)) return [];
  const tests = matchers.map(testOf);
  if (!tests.every((t) => t !== null)) return [];
  return hosts.filter((host) => tests.every((holds) => holds(host)));
}

/** The active silences on one of these hosts, in their order. */
export function silencesOn(silences: readonly Silence[], hosts: readonly string[]): Silence[] {
  return silences.filter((s) => s.state === 'active' && hostsOf(s, hosts).length > 0);
}
