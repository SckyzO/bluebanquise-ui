import { afterEach, expect, it, vi } from 'vitest';
import { listAt, readable } from './checks';

afterEach(() => {
  vi.restoreAllMocks();
});

it('readable logs a fault once, until it changes or comes back after a good answer', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  const check = readable(listAt(), (body: (string | null)[]) => {
    for (const one of body) if (one !== null) throw new Error(one);
  });
  const logged = (...bodies: unknown[]) => {
    log.mockClear();
    for (const body of bodies) check(body);
    return log.mock.calls.map(([error]) => (error as Error).message);
  };
  expect(check([null])).toBe(true);
  expect(check(['no host'])).toBe(false);
  expect(check(['no host'])).toBe(false);
  expect(log).toHaveBeenCalledTimes(1);
  expect(logged(['no host'], ['no name'], ['no name'], ['no host'])).toEqual([
    'no name',
    'no host',
  ]);
  expect(logged(['no host'], [null], ['no host'], ['no host'])).toEqual(['no host']);
  // Not a good answer, and nothing to log.
  expect(logged({}, ['no host'])).toEqual([]);
});
