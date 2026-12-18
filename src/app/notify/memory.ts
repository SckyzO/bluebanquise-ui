export const NOTIFIED_KEY = 'bbui.notified';
const KEEP_MS = 86_400_000;

function read(now: number): Record<string, number> {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(NOTIFIED_KEY);
    if (raw === null) return {};
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: forgetting costs at most one repeated notification.
    return {};
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) return {};
  const kept: Record<string, number> = {};
  for (const [key, at] of Object.entries(stored)) {
    if (typeof at === 'number' && now - at <= KEEP_MS) kept[key] = at;
  }
  return kept;
}

/** The keys notified in the last 24 h. */
export function loadNotified(now: number): Set<string> {
  return new Set(Object.keys(read(now)));
}

/** Remembers `keys` as notified at `now`, and drops what is older than 24 h. */
export function rememberNotified(keys: string[], now: number): void {
  const entries = read(now);
  for (const key of keys) entries[key] = now;
  try {
    localStorage.setItem(NOTIFIED_KEY, JSON.stringify(entries));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
