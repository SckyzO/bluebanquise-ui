// Silences on nodes: the host matcher BBUI writes for a node list, and the nodes a silence is on,
// read as Alertmanager reads its matchers.
import type { Silence } from './model';

/**
 * Alertmanager has no end at a maintenance's end: a silence "until the maintenance ends" gets an
 * `endsAt` this far ahead, a safety expiry for a maintenance that never ends, and BBUI's store
 * expires it once none of its nodes is in maintenance.
 */
export const SILENCE_UNTIL_MAINTENANCE_MS = 7 * 24 * 3600e3;

type Matcher = Silence['matchers'][number];

// RE2 and JavaScript read these the same: a host name holding one would match more than itself.
const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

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

// Alertmanager anchors a regex matcher: `c30` holds c30, not c301. Throws a SyntaxError for a
// regex JavaScript cannot read.
function testOf(m: Matcher): (host: string) => boolean {
  if (!m.isRegex) return (host) => (m.value === host) === m.isEqual;
  const re = new RegExp(`^(?:${m.value})$`);
  return (host) => re.test(host) === m.isEqual;
}

/**
 * The hosts among `hosts` that the silence's host matchers hold, whatever its state. A silence names
 * nodes with `=` or `=~`: with neither, it is on no node, however much it mutes. Every host matcher
 * holds, as in Alertmanager, so a `!=` beside them takes its hosts out. A regex JavaScript cannot
 * read (RE2 has syntax it lacks, such as `(?i)`) puts the silence on no node.
 */
export function hostsOf(s: Silence, hosts: readonly string[]): string[] {
  const matchers = s.matchers.filter((m) => m.name === 'host');
  if (!matchers.some((m) => m.isEqual)) return [];
  let tests: ((host: string) => boolean)[];
  try {
    tests = matchers.map(testOf);
  } catch (e) {
    if (e instanceof SyntaxError) return [];
    throw e;
  }
  return hosts.filter((host) => tests.every((holds) => holds(host)));
}

/** The active silences on one of these hosts, in their order. */
export function silencesOn(silences: readonly Silence[], hosts: readonly string[]): Silence[] {
  return silences.filter((s) => s.state === 'active' && hostsOf(s, hosts).length > 0);
}
