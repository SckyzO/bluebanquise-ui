// The first-seen times' rule (store design, section 10): which keys a report drops, adds and keeps.

// A first-seen key not sent for this long goes.
const FIRST_SEEN_KEPT = 86_400_000;

/**
 * What a report of `keys` at `now` does to the keys `held`: `gone` are the keys not sent for a day,
 * `fresh` the sent keys to add, a gone one among them, and `kept` the sent keys that stay and were
 * sent now. A key sent twice counts once. It changes nothing: the caller deletes, then adds.
 */
export function firstSeenChange(
  held: ReadonlyMap<string, { at: number; lastSent: number }>,
  keys: readonly string[],
  now: number
): { gone: string[]; fresh: string[]; kept: string[] } {
  const gone = [...held]
    .filter(([, seen]) => now - seen.lastSent >= FIRST_SEEN_KEPT)
    .map(([key]) => key);
  const dropped = new Set(gone);
  const fresh: string[] = [];
  const kept: string[] = [];
  for (const key of new Set(keys)) {
    (held.has(key) && !dropped.has(key) ? kept : fresh).push(key);
  }
  return { gone, fresh, kept };
}
