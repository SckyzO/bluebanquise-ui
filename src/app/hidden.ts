/** Whether something is hidden, and a call at each change. */
export type Hidden = {
  now(): boolean;
  /** Gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
};

/** A page that ran nothing for longer: the machine slept, or the browser held the page still. */
export const ASLEEP_MS = 30_000;

/** The browser tab this page is in. */
export const hiddenTab: Hidden = {
  now: () => document.visibilityState === 'hidden',
  subscribe(listener) {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
};
