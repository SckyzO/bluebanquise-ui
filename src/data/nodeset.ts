// Node sets as ClusterShell writes them: c[001-004,010],login1 ↔ a list of host names.

/** A node set that cannot be read; the message says why, for the user. */
export class NodesetError extends Error {
  override name = 'NodesetError';
}

// ClusterShell keeps every name of a range in memory: c[1-100000000] would take gigabytes. The
// packs count a node set before they expand it; the largest cluster BBUI is made for has 20,000 hosts.
const MAX_HOSTS = 30_000;

// Nor may the names be long: c[1-30000] followed by 1000 digits is 1010 characters of text and
// 30 MB of names. 30,000 names of a dozen characters fit.
const MAX_NAME_CHARS = 400_000;

/** The longest text a link may hand to `expandBounded`: no real node set comes near it. */
export const NODESET_TEXT_MAX = 2048;

// Elements are separated by the commas outside brackets: c[1-2,5],login1 → c[1-2,5] and login1.
function elements(text: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let current = '';
  for (const ch of text) {
    if (ch === '[') depth++;
    if (ch === ']') depth--;
    if (depth < 0) throw new NodesetError(`"]" without "[" in "${text}"`);
    if (depth > 1) throw new NodesetError(`Brackets inside brackets in "${text}"`);
    if (ch === ',' && depth === 0) {
      out.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  if (depth > 0) throw new NodesetError(`"[" not closed in "${text}"`);
  out.push(current);
  return out;
}

// The numbers of one bracket: 001-004,010 → 001, 002, 003, 004, 010.
function numbers(inner: string, element: string): string[] {
  if (inner === '') throw new NodesetError(`Empty brackets in "${element}"`);
  const out: string[] = [];
  // The bracket's total is checked before a range is built: [1-30000,1-30000,…] must not fill the
  // memory with names that the product check of expand() would refuse afterwards.
  const tooMany = () => new NodesetError(`The bracket has more than ${MAX_HOSTS} hosts`);
  for (const part of inner.split(',')) {
    const single = /^\d+$/.exec(part);
    if (single) {
      if (out.length + 1 > MAX_HOSTS) throw tooMany();
      out.push(part);
      continue;
    }
    const range = /^(\d+)-(\d+)$/.exec(part);
    if (!range) throw new NodesetError(`"${part}" is not a number or a range in "${element}"`);
    const [, first, last] = range;
    const start = Number(first);
    const end = Number(last);
    // Beyond 2^53 `i++` stops advancing, and the loop below never ends.
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
      throw new NodesetError(`The range ${part} has a number that is too large in "${element}"`);
    }
    if (end < start) throw new NodesetError(`The range ${part} goes backwards in "${element}"`);
    if (end - start + 1 > MAX_HOSTS) {
      throw new NodesetError(`The range ${part} has more than ${MAX_HOSTS} hosts`);
    }
    if (out.length + (end - start + 1) > MAX_HOSTS) throw tooMany();
    for (let i = start; i <= end; i++) out.push(String(i).padStart(first.length, '0'));
  }
  return out;
}

/** Every host name of a node set, in order. Throws NodesetError on a malformed set. */
export function expand(ns: string): string[] {
  const text = ns.replace(/\s+/g, '');
  if (text === '') throw new NodesetError('The node set is empty');
  const out: string[] = [];
  for (const element of elements(text)) {
    if (element === '') throw new NodesetError(`Empty element in "${text}"`);
    // Each bracket multiplies the names: r[1-2]n[1-2] gives 4 hosts.
    let names = [''];
    for (const [, literal, inner] of element.matchAll(/([^[]*)(?:\[([^\]]*)\])?/g)) {
      if (literal === '' && inner === undefined) continue;
      const values = inner === undefined ? [''] : numbers(inner, element);
      if (names.length * values.length + out.length > MAX_HOSTS) {
        throw new NodesetError(`The node set has more than ${MAX_HOSTS} hosts`);
      }
      const longest = Math.max(...values.map((v) => v.length)) + literal.length;
      if (names.length * values.length * (longest + (names[0]?.length ?? 0)) > MAX_NAME_CHARS) {
        throw new NodesetError('The node set has names that are too long');
      }
      names = names.flatMap((name) => values.map((value) => name + literal + value));
    }
    out.push(...names);
  }
  return out;
}

/**
 * `expand` for a text that came from a link, which anyone can craft: a text over
 * `NODESET_TEXT_MAX` is refused before it is read.
 */
export function expandBounded(ns: string): string[] {
  if (ns.length > NODESET_TEXT_MAX) {
    throw new NodesetError(`A node set is at most ${NODESET_TEXT_MAX} characters`);
  }
  return expand(ns);
}

/** The hosts of a text that a field or a link holds, none when it is blank, or why it is no node set. */
export function readNodeset(text: string): { hosts: string[] } | { error: string } {
  if (text.trim() === '') return { hosts: [] };
  try {
    return { hosts: expandBounded(text) };
  } catch (e) {
    if (e instanceof NodesetError) return { error: e.message };
    throw e;
  }
}

// Where the number at the end of a name starts. A regular expression would try again from each
// digit, and take seconds on a name of 100,000 of them.
function numberAt(name: string): number {
  let at = name.length;
  while (at > 0 && name[at - 1] >= '0' && name[at - 1] <= '9') at--;
  return at;
}

/** The shortest node set of these names, in the order their prefixes first appear. */
export function fold(names: string[]): string {
  // Names are grouped by the text before their last number and the width of that number, so
  // c001 and c1 stay apart.
  const groups = new Map<string, { prefix: string; width: number; numbers: number[] } | null>();
  for (const name of names) {
    const at = numberAt(name);
    const prefix = name.slice(0, at);
    const digits = name.slice(at);
    // Beyond 2^53 a number would come back as another one.
    if (digits === '' || !Number.isSafeInteger(Number(digits))) {
      groups.set(`=${name}`, null);
      continue;
    }
    const key = `${digits.length}:${prefix}`;
    const group = groups.get(key) ?? { prefix, width: digits.length, numbers: [] };
    group.numbers.push(Number(digits));
    groups.set(key, group);
  }
  return [...groups]
    .map(([key, group]) => {
      if (group === null) return key.slice(1);
      const pad = (n: number) => String(n).padStart(group.width, '0');
      const sorted = [...new Set(group.numbers)].sort((a, b) => a - b);
      if (sorted.length === 1) return group.prefix + pad(sorted[0]);
      const ranges: string[] = [];
      let start = sorted[0];
      let prev = sorted[0];
      for (const n of [...sorted.slice(1), Infinity]) {
        if (n === prev + 1) {
          prev = n;
          continue;
        }
        ranges.push(start === prev ? pad(start) : `${pad(start)}-${pad(prev)}`);
        start = prev = n;
      }
      return `${group.prefix}[${ranges.join(',')}]`;
    })
    .join(',');
}

/** The most characters of a set that a sentence says: a link can hold 2048, and name 30,000 hosts. */
export const SAID_MAX = 60;
/** The names it says when it cannot say them all. */
const NAMED = 3;

/** A set for a sentence: folded, or "c[003,007,012] and 144 more" when that is long. */
export function namesText(names: string[]): string {
  const all = fold(names);
  return all.length <= SAID_MAX || names.length <= NAMED
    ? all
    : `${fold(names.slice(0, NAMED))} and ${names.length - NAMED} more`;
}

/** The verb of a sentence about these nodes. */
export const isOrAre = (names: readonly string[]) => (names.length === 1 ? 'is' : 'are');

/** "c017", "4 nodes (c[301-304])", "147 nodes (c[003,007,012] and 144 more)". */
export const countedNames = (names: string[]): string =>
  names.length === 1 ? names[0]! : `${names.length} nodes (${namesText(names)})`;

/** `text` with its long sets as `namesText` says them, for a notice. Its other words stay whole. */
export function shortSets(text: string): string {
  // A set has no space; the sentence can go on after it with a mark.
  return text.replace(/(\S+?)([.,:;]?)(?=\s|$)/g, (all, word: string, mark: string) => {
    if (word.length <= SAID_MAX) return all;
    try {
      // Any word reads as one name: `namesText` gives it back.
      return namesText(expand(word)) + mark;
    } catch (e) {
      if (e instanceof NodesetError) return all;
      throw e;
    }
  });
}
