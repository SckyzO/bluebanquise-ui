// The first-seen times' rule (store design, section 10): which keys a report drops, adds and keeps.

// A first-seen key not sent for this long goes.
const FIRST_SEEN_KEPT = 86_400_000;

/** A key whose failure is over: its pack said so of the node at `at`, ms, or later. */
export interface EndedKey {
  key: string;
  at: number;
}

/**
 * What a report of `keys` and `ended` does at `now` to the keys `held`: `gone` are the keys not sent
 * for a day and the ended ones, `fresh` the sent keys to add, a gone one among them, and `kept` the
 * sent keys that stay and were sent now. A key ends when its failure was over after it was first
 * seen: a page whose data is older does not end what another has seen since. One that is sent too
 * does not end. With `heldOnly` nothing is fresh: the report of a page that reads its packs no more
 * keeps the times held, and does not bring back what has ended since. A key sent twice counts once.
 * It changes nothing: the caller deletes, then adds.
 */
export function firstSeenChange(
  held: ReadonlyMap<string, { at: number; lastSent: number }>,
  keys: readonly string[],
  ended: readonly EndedKey[],
  now: number,
  heldOnly = false
): { gone: string[]; fresh: string[]; kept: string[] } {
  const sent = new Set(keys);
  const over = new Set(
    ended
      .filter(({ key, at }) => !sent.has(key) && at > (held.get(key)?.at ?? Infinity))
      .map(({ key }) => key)
  );
  const gone = [...held]
    .filter(([key, seen]) => over.has(key) || now - seen.lastSent >= FIRST_SEEN_KEPT)
    .map(([key]) => key);
  const dropped = new Set(gone);
  const fresh: string[] = [];
  const kept: string[] = [];
  for (const key of sent) {
    if (held.has(key) && !dropped.has(key)) kept.push(key);
    else if (!heldOnly) fresh.push(key);
  }
  return { gone, fresh, kept };
}
