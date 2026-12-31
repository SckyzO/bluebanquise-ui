import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach, vi } from 'vitest';
import { setWindowWidth } from './test-window';

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(cleanup);

// Vitest does not stop the body of a test that passes its limit: left alone, it goes on beside the
// next tests, and React draws nothing for them while its act() is open, nor always after. Before the
// cleanup, whose act() must be alone too: the hooks run last in, first out.
afterEach(async ({ signal }) => {
  if (!signal.aborted) return;
  vi.useRealTimers();
  // Testing Library sets it for as long as an act() is open.
  const react = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
  while (react.IS_REACT_ACT_ENVIRONMENT) await new Promise((resolve) => setTimeout(resolve));
});

// A desktop wide enough for every column, unless a test says otherwise.
beforeEach(() => setWindowWidth(1920));

// jsdom has no ResizeObserver; Cosmos floating panels (menus, popovers) need one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
