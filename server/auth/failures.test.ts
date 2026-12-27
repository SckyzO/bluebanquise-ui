import { beforeEach, describe, expect, it } from 'vitest';
import { createFailures, MAX_CLIENTS, Throttled } from './failures';

const A = '192.0.2.10';
const B = '192.0.2.20';

let now: number;
let limit: { maxFailures: number; failureWindow: number };
let log: string[];
let failures: ReturnType<typeof createFailures>;

beforeEach(() => {
  now = 5_000;
  limit = { maxFailures: 3, failureWindow: 60 };
  log = [];
  failures = createFailures({ limit: () => limit, now: () => now, log: (line) => log.push(line) });
});

/** The seconds a client is told to wait, or 0. */
function waitOf(client: string | null): number {
  try {
    failures.refuse(client);
    return 0;
  } catch (error) {
    if (!(error instanceof Throttled)) throw error;
    expect(error.client).toBe(client);
    return error.seconds;
  }
}
function fail(client: string | null, times = 1): void {
  for (let i = 0; i < times; i++) failures.record(client);
}

describe('a client', () => {
  it('is refused from its last allowed failure, and no other with it', () => {
    fail(A, 2);
    expect(waitOf(A)).toBe(0);
    fail(A);
    expect(waitOf(A)).toBe(60);
    expect(waitOf(B)).toBe(0);
  });

  it('is told how long until enough failures leave the window', () => {
    fail(A);
    now += 20_000;
    fail(A);
    now += 10_000;
    fail(A);
    expect(waitOf(A)).toBe(30);
    now += 29_001;
    expect(waitOf(A)).toBe(1);
    now += 999;
    expect(waitOf(A)).toBe(0);
    // One place is free, not three.
    fail(A);
    expect(waitOf(A)).toBe(20);
  });

  it('does not wait longer for asking again', () => {
    fail(A, 3);
    now += 30_000;
    for (let i = 0; i < 50; i++) expect(waitOf(A)).toBe(30);
    now += 30_000;
    expect(waitOf(A)).toBe(0);
  });

  it('waits for the last failures when more came in than allowed', () => {
    fail(A, 3);
    now += 10_000;
    // Its check had begun before.
    fail(A);
    now += 50_000;
    expect(waitOf(A)).toBe(0);
    fail(A, 2);
    expect(waitOf(A)).toBe(10);
  });
});

describe('the settings', () => {
  it('count at once when they change', () => {
    fail(A, 3);
    limit = { maxFailures: 4, failureWindow: 60 };
    expect(waitOf(A)).toBe(0);
    limit = { maxFailures: 2, failureWindow: 60 };
    expect(waitOf(A)).toBe(60);
    now += 10_000;
    limit = { maxFailures: 2, failureWindow: 10 };
    expect(waitOf(A)).toBe(0);
  });
});

describe('a login with no known client', () => {
  it('is never refused, and said once', () => {
    fail(null, 20);
    expect(waitOf(null)).toBe(0);
    expect(log).toEqual([
      'A login failed with no client address in X-Forwarded-For: BBUI does not limit the failed logins of such requests. If they come from the proxy, have it add the address',
    ]);
  });
});

describe('the log', () => {
  it('says once that a client is refused, with no name nor password', () => {
    fail(A, 5);
    expect(log).toEqual([`Too many failed logins from ${A}: 3 within 60 s, refused for now`]);
    now += 60_000;
    fail(A, 3);
    expect(log).toHaveLength(2);
  });
});

it('follows a limited number of clients, and forgets the oldest first', () => {
  expect(MAX_CLIENTS).toBe(10_000);
  fail(A, 3);
  fail(B, 3);
  for (let i = 0; i < MAX_CLIENTS - 1; i++) fail(`10.0.${i >> 8}.${i & 255}`);
  expect(waitOf(A)).toBe(0);
  expect(waitOf(B)).toBe(60);
});
