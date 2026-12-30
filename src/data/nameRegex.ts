// Many names as one short regex, in the syntax that Prometheus reads (RE2).
import { escapeRegex } from './logQuery';

/** The names that start alike, by their next character; '' when one ends here. */
type Tree = Map<string, Tree>;

function treeOf(names: Iterable<string>): Tree {
  const root: Tree = new Map();
  for (const name of names) {
    let at = root;
    for (const char of [...name, '']) {
      let next = at.get(char);
      if (next === undefined) at.set(char, (next = new Map()));
      at = next;
    }
  }
  return root;
}

const inClass = (char: string) => char.replace(/[\\\]^-]/, '\\$&');

/** One of these characters, in order: `[13-5]`. */
function classOf(chars: string[]): string {
  if (chars.length === 1) return escapeRegex(chars[0]!);
  const runs: [first: string, last: string][] = [];
  for (const char of chars) {
    const run = runs.at(-1);
    if (run && char.codePointAt(0) === run[1].codePointAt(0)! + 1) run[1] = char;
    else runs.push([char, char]);
  }
  const text = runs.map(([a, b]) => {
    const [first, last] = [inClass(a), inClass(b)];
    if (a === b) return first;
    return a.codePointAt(0)! + 1 === b.codePointAt(0) ? first + last : `${first}-${last}`;
  });
  return `[${text.join('')}]`;
}

function regexOf(tree: Tree): string {
  // The characters that the same names follow share a class.
  const byRest = new Map<string, string[]>();
  for (const char of [...tree.keys()].filter((c) => c !== '').sort()) {
    const rest = regexOf(tree.get(char)!);
    byRest.set(rest, [...(byRest.get(rest) ?? []), char]);
  }
  const ways = [...byRest].map(([rest, chars]) => classOf(chars) + rest);
  if (ways.length === 0) return '';
  const isOptional = tree.has('');
  const any = ways.length === 1 && !isOptional ? ways[0]! : `(${ways.join('|')})`;
  return isOptional ? `${any}?` : any;
}

/**
 * A regex that holds for each of `names` and for nothing else, once anchored at both ends:
 * `c(00[1-9]|010)`. A suffix can follow it as it is.
 */
export const nameRegex = (names: Iterable<string>): string => regexOf(treeOf(names));
