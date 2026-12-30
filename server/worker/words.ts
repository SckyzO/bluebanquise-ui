// The words of a pack, as the worker writes them: in the note of a node, an entry or a line of the log.
import { STORE_TEXT_MAX } from '../../src/data/validate';
import { flat } from '../oneLine';

/** The most characters of what a pack says at once: an entry may have five reasons. */
const WORDS_MAX = 200;

const cut = (text: string, max: number) =>
  text.length <= max ? text : `${text.slice(0, max - 1)}…`;

/**
 * What a pack says, on one line that is not too long. Said of `host`, it calls it the node: an entry
 * names the hosts beside it, and those that failed for the same reason then have one line.
 */
export function wordsOf(said: string, host?: string): string {
  const line = flat(said);
  if (host === undefined) return cut(line, WORDS_MAX);
  const name = host.replaceAll('.', '\\.');
  const own = new RegExp(`(?<![\\w.-])${name}(?![\\w-]|\\.\\w)`, 'g');
  return cut(line.replace(own, 'the node'), WORDS_MAX);
}

/** The text of an entry, cut to what the store keeps, less the `room` for what comes after it. */
export const entryText = (text: string, room = 0): string => cut(text, STORE_TEXT_MAX - room);
