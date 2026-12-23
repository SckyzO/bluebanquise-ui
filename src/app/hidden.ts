/** Whether something is hidden, and a call at each change. */
export type Hidden = {
  now(): boolean;
  /** Gives back the unsubscribe function. */
  subscribe(listener: () => void): () => void;
};

/** The browser tab this page is in. */
export const hiddenTab: Hidden = {
  now: () => document.visibilityState === 'hidden',
  subscribe(listener) {
    document.addEventListener('visibilitychange', listener);
    return () => document.removeEventListener('visibilitychange', listener);
  },
};
