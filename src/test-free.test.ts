import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { freeLastTest } from './test-free';

setFlagsFromString('--expose_gc');
const collectGarbage = runInNewContext('gc') as () => void;

// Neither waits for anything, as most tests of a page.
describe('freeLastTest', () => {
  beforeEach(freeLastTest);

  let page: WeakRef<object>;

  it('one holds its page while it runs', () => {
    // Left faked: the turn before the next test does not depend on it.
    vi.useFakeTimers();
    page = new WeakRef({});
    collectGarbage();
    expect(page.deref()).toBeDefined();
  });

  it('the next one finds it gone', () => {
    vi.useRealTimers();
    collectGarbage();
    expect(page.deref()).toBeUndefined();
  });
});
