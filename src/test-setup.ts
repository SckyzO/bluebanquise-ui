import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setWindowWidth } from './test-window';

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(cleanup);

// Vitest does not stop the body of a test that passes its limit: left alone, it goes on beside the
// next tests, and React draws nothing for them while its act() is open, nor always after. Before the
// cleanup, whose act() must be alone too: the hooks run last in, first out. An act() that never ends
// is left after 5 s, under the limit of a hook: past that one, Vitest skips the cleanup.
afterEach(async ({ signal }) => {
  if (!signal.aborted) return;
  vi.useRealTimers();
  // Testing Library sets it for as long as an act() is open.
  const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const end = Date.now() + 5000;
  while (react.IS_REACT_ACT_ENVIRONMENT && Date.now() < end)
    await new Promise((resolve) => setTimeout(resolve));
});

// A desktop wide enough for every column, unless a test says otherwise.
beforeEach(() => setWindowWidth(1920));

// The tests load no stylesheet, and Cosmos's Clipboard hides one of its two labels with this class:
// without it, a query by name would read both. A test that runs in Node has no document.
if (typeof document !== 'undefined') {
  const invisible = document.createElement('style');
  invisible.textContent = '.invisible { visibility: hidden; }';
  document.head.append(invisible);
}

// jsdom has no ResizeObserver; Cosmos floating panels (menus, popovers) need one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
