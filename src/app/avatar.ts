import { useSyncExternalStore } from 'react';

export const AVATAR_KEY = 'bbui.avatar';

const listeners = new Set<() => void>();

/** The profile photo as a data URL, or null: none saved, or storage blocked. */
export function loadAvatar(): string | null {
  try {
    return localStorage.getItem(AVATAR_KEY);
  } catch {
    // Blocked storage only costs the photo; the Shell reads this on every page and must not crash.
    return null;
  }
}

/** Save the photo, or remove it with null. False on a storage error, with nothing changed. */
export function saveAvatar(dataUrl: string | null): boolean {
  try {
    if (dataUrl === null) localStorage.removeItem(AVATAR_KEY);
    else localStorage.setItem(AVATAR_KEY, dataUrl);
  } catch {
    return false;
  }
  listeners.forEach((notify) => notify());
  return true;
}

// Another tab's change arrives as a `storage` event. A null key is that tab's `localStorage.clear()`.
function onStorage(event: StorageEvent) {
  if (event.key === AVATAR_KEY || event.key === null) listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage);
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (listeners.size === 0) window.removeEventListener('storage', onStorage);
  };
}

export function useAvatar(): string | null {
  return useSyncExternalStore(subscribe, loadAvatar, () => null);
}
