import { expect, test } from 'vitest';
import { workersOf } from './workers';

test.each([
  [1, 1],
  [2, 1],
  [6, 3],
  [16, 8],
  [32, 8],
])('on %i cores with nothing asked, %i browsers', (cores, browsers) => {
  expect(workersOf(undefined, cores)).toBe(browsers);
  // What docker compose passes when the variable is not set.
  expect(workersOf('', cores)).toBe(browsers);
  expect(workersOf(' ', cores)).toBe(browsers);
});

test('E2E_WORKERS decides, whatever the cores', () => {
  // make takes a value with spaces around it.
  expect(workersOf(' 4 ', 32)).toBe(4);
  expect(workersOf('1', 32)).toBe(1);
  expect(workersOf('4', 32)).toBe(4);
  expect(workersOf('8', 2)).toBe(8);
});

test.each(['0', '9', '10', '-1', '2.5', 'four', '50%', '2 4'])(
  'E2E_WORKERS=%j is refused',
  (asked) => {
    expect(() => workersOf(asked, 32)).toThrow(`E2E_WORKERS must be from 1 to 8, not '${asked}'`);
  }
);
