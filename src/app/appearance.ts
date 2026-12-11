import { CUSTOMIZER_DEFAULT_VALUE, type CustomizerValue } from '@sckyzo/cosmos-react';

const STORAGE_KEY = 'bbui.appearance';

export const DEFAULT_APPEARANCE: CustomizerValue = {
  ...CUSTOMIZER_DEFAULT_VALUE,
  theme: 'deep-blue',
  accent: 'blue',
};

export function loadAppearance(): CustomizerValue {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw === null) return DEFAULT_APPEARANCE;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: the appearance is a preference, start from the defaults.
    return DEFAULT_APPEARANCE;
  }
  if (typeof stored !== 'object' || stored === null || Array.isArray(stored)) {
    return DEFAULT_APPEARANCE;
  }
  return { ...DEFAULT_APPEARANCE, ...stored };
}

export function saveAppearance(value: CustomizerValue): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
