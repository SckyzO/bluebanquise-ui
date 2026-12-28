import { SAID_MAX, namesText } from '../../data/nodeset';

// What a reason takes from the set has no space, and its own words are short.
export const shorten = (reason: string) =>
  reason.replace(/\S+/g, (word) =>
    word.length <= SAID_MAX ? word : `${word.slice(0, SAID_MAX)}…${word.endsWith('"') ? '"' : ''}`
  );

/** Names the hosts of a set that are not in the inventory, or null when they all are. */
export function goneText(names: string[], known: ReadonlySet<string>): string | null {
  const gone = [...new Set(names)].filter((name) => !known.has(name));
  return gone.length === 0 ? null : shorten(`Not in the inventory: ${namesText(gone)}`);
}

/** `reason`, then what the list shows all the same. */
export const andList = (reason: string, list: string) =>
  `${reason}${reason.endsWith('…') ? '' : '.'} The list ${list}.`;

/**
 * What to say of the set of a link, whose hosts of the inventory are listed: the ones that are not
 * there, or null when they all are.
 */
export function linkText(names: string[], known: ReadonlySet<string>): string | null {
  const gone = goneText(names, known);
  return gone !== null && names.some((name) => known.has(name))
    ? andList(gone, 'shows the others')
    : gone;
}
