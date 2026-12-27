import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { setWindowWidth } from './test-window';

// Vitest runs without globals, so Testing Library cannot register its own cleanup.
afterEach(cleanup);

// A desktop wide enough for every column, unless a test says otherwise.
beforeEach(() => setWindowWidth(1920));

// jsdom has no ResizeObserver; Cosmos floating panels (menus, popovers) need one.
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
