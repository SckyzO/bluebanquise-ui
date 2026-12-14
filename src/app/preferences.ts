const STORAGE_KEY = 'bbui.preferences';

export type TimeZonePref = 'local' | 'utc';

// Later slices join this record one by one; `version` stays 1 while a missing field only means
// "use its default".
export interface Preferences {
  version: 1;
  times: TimeZonePref;
}

export const DEFAULT_PREFERENCES: Readonly<Preferences> = Object.freeze({
  version: 1,
  times: 'local',
});

const TIME_ZONES: readonly TimeZonePref[] = ['local', 'utc'];

// Each field is read on its own: a stored value that is invalid costs that field its default,
// not the whole record.
export function loadPreferences(): Preferences {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_PREFERENCES;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: preferences are not worth a crash, start from the defaults.
    return DEFAULT_PREFERENCES;
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
    return DEFAULT_PREFERENCES;
  }
  const record = stored as Record<string, unknown>;
  return {
    version: 1,
    times: TIME_ZONES.find((zone) => zone === record.times) ?? DEFAULT_PREFERENCES.times,
  };
}

export function savePreferences(preferences: Preferences): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(preferences));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
