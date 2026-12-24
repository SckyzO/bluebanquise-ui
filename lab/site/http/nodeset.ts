import { expand, fold, NodesetError } from '../../../src/data/nodeset';

// The `hosts` of a write, as `nodeset_field` of the packs reads it: the text is checked, its names
// counted before they are expanded, and each name must be one the pack knows.

export type NodesetWords = {
  noun: 'host' | 'node';
  /** What the pack knows, for the count message: `this pack knows 488`. */
  known: string;
  /** What an unknown name is: `not Slurm nodes`. */
  unknown: string;
};

const MAX_TEXT = 1000;

/**
 * The number of names of a nodeset, counted as the packs' `nodeset_size` does (the product of
 * the brackets of each element, the elements added), or null when it cannot count it. A range
 * that goes backwards counts none: reading it is the expansion's to refuse.
 */
export function nodesetSize(text: string): number | null {
  let total = 0;
  for (const element of text.split(/,(?![^[]*\])/)) {
    if (/[[\]]/.test(element.replace(/\[[^[\]]*\]/g, ''))) return null;
    let size = 1;
    for (const [, inner] of element.matchAll(/\[([^[\]]*)\]/g)) {
      let count = 0;
      for (const part of inner.split(',')) {
        const range = /^(\d+)(?:-(\d+))?$/.exec(part);
        if (range === null) return null;
        count += range[2] === undefined ? 1 : Math.max(0, Number(range[2]) - Number(range[1]) + 1);
      }
      size *= count;
    }
    total += size;
  }
  return total;
}

/** What comes before the number a name ends with, if any, and that number. */
const PREFIX_AND_NUMBER = /^(.*\D)?(\d*)$/;

/**
 * ClusterShell's order, in which the packs handle hosts: by prefix, then by number, the shorter ones
 * first. It holds for names that end with their only number, as the lab's do. ClusterShell compares
 * the other numbers of a name as numbers too: r01c2n1 before r01c10n1, c2-ib before c10-ib.
 */
function byPrefixThenNumber(a: string, b: string): number {
  const [, prefixA = '', numberA] = PREFIX_AND_NUMBER.exec(a)!;
  const [, prefixB = '', numberB] = PREFIX_AND_NUMBER.exec(b)!;
  if (prefixA !== prefixB) return prefixA < prefixB ? -1 : 1;
  if (numberA.length !== numberB.length) return numberA.length - numberB.length;
  return numberA === numberB ? 0 : numberA < numberB ? -1 : 1;
}

/**
 * The hosts of the body's `hosts`, each one the pack knows, once and in ClusterShell's order whatever
 * the text, or the 400 message. The count takes each name as often as the text gives it, as the packs do.
 */
export function readHosts(
  body: Record<string, unknown>,
  known: readonly string[],
  words: NodesetWords
): { hosts: string[] } | { error: string } {
  const { hosts } = body;
  if (typeof hosts !== 'string' || hosts.trim() === '') {
    return { error: `hosts is needed: a ${words.noun} or a nodeset, for example c[001-004]` };
  }
  const text = hosts.trim();
  if (text.length > MAX_TEXT || !/^[A-Za-z0-9_.\-[\],]+$/.test(text)) {
    return {
      error: `hosts must be ${words.noun} names, ranges and lists, for example c[001-004],login1`,
    };
  }
  // The count comes before the expansion, whose own refusal past 10 000 hosts words it otherwise.
  const size = nodesetSize(text);
  if (size === null) return { error: `hosts is not a valid nodeset: ${text}` };
  if (size > known.length) {
    return { error: `hosts gives ${size} ${words.noun}s, ${words.known}` };
  }
  let names: string[];
  try {
    names = [...new Set(expand(text))].sort(byPrefixThenNumber);
  } catch (error) {
    if (error instanceof NodesetError) {
      return { error: `hosts is not a valid nodeset: ${error.message}` };
    }
    throw error;
  }
  const knownSet = new Set(known);
  const unknown = names.filter((name) => !knownSet.has(name));
  if (unknown.length > 0) return { error: `${words.unknown}: ${fold(unknown)}` };
  return { hosts: names };
}
