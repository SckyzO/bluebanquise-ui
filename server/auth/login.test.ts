import { beforeEach, describe, expect, it } from 'vitest';
import { UNKNOWN_USER_HASH, verifyPassword } from './hash';
import {
  createLoginCache,
  LOGIN_CHECKS_AT_ONCE,
  LOGIN_QUEUE,
  LOGIN_TTL_MS,
  TooManyLogins,
} from './login';

type Pending = { resolve(ok: boolean): void; reject(error: Error): void };

let calls: number;
let pending: Pending[];
let now: number;
let version: number;
let cache: ReturnType<typeof createLoginCache>;

beforeEach(() => {
  calls = 0;
  pending = [];
  now = 1_000;
  version = 1;
  cache = createLoginCache({
    verify: () => {
      calls++;
      return new Promise((resolve, reject) => pending.push({ resolve, reject }));
    },
    now: () => now,
    version: () => version,
  });
});

/** Ends the oldest check still running. */
function settle(ok: boolean): void {
  pending.shift()!.resolve(ok);
}

/** Logs jdoe in, so that the pass is remembered. */
async function pass(): Promise<void> {
  const login = cache.verify('h', 'pw', 'jdoe');
  settle(true);
  expect(await login).toBe(true);
}

describe('a pass', () => {
  it('is remembered until it has not been used for 5 minutes', async () => {
    expect(LOGIN_TTL_MS).toBe(300_000);
    await pass();
    now += 300_000;
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('lasts as long as it is used', async () => {
    await pass();
    for (const minutes of [4, 8, 12]) {
      now = 1_000 + minutes * 60_000;
      expect(await cache.verify('h', 'pw', 'jdoe')).toBe(true);
    }
    expect(calls).toBe(1);
    now += 299_999;
    expect(await cache.verify('h', 'pw', 'jdoe')).toBe(true);
    expect(calls).toBe(1);
    now += 300_000;
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('keeps two users apart, even with the same password and hash', async () => {
    await pass();
    void cache.verify('h', 'pw', 'akim');
    expect(calls).toBe(2);
  });

  it('says nothing of another password or another hash', async () => {
    await pass();
    void cache.verify('h', 'other', 'jdoe');
    void cache.verify('other', 'pw', 'jdoe');
    expect(calls).toBe(3);
  });

  it('is forgotten when the users change, even if it was just used', async () => {
    await pass();
    now += 240_000;
    expect(await cache.verify('h', 'pw', 'jdoe')).toBe(true);
    version++;
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });
});

describe('a check that does not pass', () => {
  it('is never remembered when it fails', async () => {
    const wrong = cache.verify('h', 'nope', 'jdoe');
    settle(false);
    expect(await wrong).toBe(false);
    void cache.verify('h', 'nope', 'jdoe');
    expect(calls).toBe(2);
  });

  it('reaches everyone who waits when it throws, and is not remembered', async () => {
    const all = Array.from({ length: 3 }, () => cache.verify('h', 'pw', 'jdoe'));
    const error = new Error('no thread');
    pending.shift()!.reject(error);
    expect(await Promise.allSettled(all)).toEqual(
      Array(3).fill({ status: 'rejected', reason: error })
    );
    expect(calls).toBe(1);
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });
});

describe('requests that arrive together', () => {
  it.each([true, false])('share one check that answers %s', async (ok) => {
    const all = Array.from({ length: 10 }, () => cache.verify('h', 'pw', 'jdoe'));
    settle(ok);
    expect(await Promise.all(all)).toEqual(Array(10).fill(ok));
    expect(calls).toBe(1);
  });
});

describe('users that change during a check', () => {
  it('forgets a check that began before', async () => {
    const old = cache.verify('h', 'pw', 'jdoe');
    version++;
    settle(true);
    expect(await old).toBe(true);
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('forgets it too when another login has seen the change first', async () => {
    const old = cache.verify('h', 'pw', 'jdoe');
    version++;
    void cache.verify('h', 'pw', 'akim');
    settle(true);
    expect(await old).toBe(true);
    void cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(3);
  });

  it('gives a later caller a check of its own', async () => {
    const before = cache.verify('h', 'pw', 'jdoe');
    version++;
    const after = cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
    settle(true);
    expect(await before).toBe(true);
    // The old check ended; the new one still runs and is still shared.
    const joined = cache.verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
    settle(false);
    expect(await Promise.all([after, joined])).toEqual([false, false]);
  });
});

describe('many logins at once', () => {
  /** A script that tries `count` passwords, all wrong. */
  const flood = (count: number) =>
    Array.from({ length: count }, (_, i) => cache.verify('h', `guess ${i}`, 'mallory'));
  /** Ends every check, those in line included. */
  async function settleAll(ok: boolean): Promise<void> {
    while (pending.length > 0) {
      settle(ok);
      await new Promise((done) => setImmediate(done));
    }
  }

  it('are checked two at a time, in the order they came', async () => {
    expect(LOGIN_CHECKS_AT_ONCE).toBe(2);
    const [first, second, third, fourth] = flood(4);
    expect(calls).toBe(2);
    settle(false);
    expect(await first).toBe(false);
    expect(calls).toBe(3);
    settle(false);
    settle(true);
    expect(await Promise.all([second, third])).toEqual([false, true]);
    expect(calls).toBe(4);
    settle(false);
    expect(await fourth).toBe(false);
  });

  it('let one that is remembered pass at once, even with the line full', async () => {
    await pass();
    const wrong = flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE);
    expect(await cache.verify('h', 'pw', 'jdoe')).toBe(true);
    await settleAll(false);
    await Promise.all(wrong);
  });

  it('are refused past the end of the line, with no check', async () => {
    const wrong = flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE);
    await expect(cache.verify('h', 'pw', 'jdoe')).rejects.toBeInstanceOf(TooManyLogins);
    await settleAll(false);
    expect(await Promise.all(wrong)).toEqual(Array(wrong.length).fill(false));
    expect(calls).toBe(wrong.length);
  });

  it('share a check that is in line, even with the line full', async () => {
    const wrong = flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE);
    const last = cache.verify('h', `guess ${wrong.length - 1}`, 'mallory');
    await settleAll(false);
    expect(await last).toBe(false);
    expect(calls).toBe(wrong.length);
  });

  it('leave the line empty behind them, for one refused before too', async () => {
    void Promise.allSettled(flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE));
    await expect(cache.verify('h', 'pw', 'jdoe')).rejects.toBeInstanceOf(TooManyLogins);
    await settleAll(false);
    calls = 0;
    await pass();
    void Promise.allSettled(flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE));
    expect(calls).toBe(1 + LOGIN_CHECKS_AT_ONCE);
    await expect(cache.verify('h', 'one more', 'mallory')).rejects.toBeInstanceOf(TooManyLogins);
  });

  it('go on after a check that throws', async () => {
    const [first, second, third] = flood(3);
    pending.shift()!.reject(new Error('no thread'));
    await expect(first).rejects.toThrow('no thread');
    expect(calls).toBe(3);
    await settleAll(false);
    expect(await Promise.all([second, third])).toEqual([false, false]);
  });
});

it('never remembers an unknown name', async () => {
  let checks = 0;
  const real = createLoginCache({
    verify: (hash, password) => {
      checks++;
      return verifyPassword(hash, password, () => {});
    },
    now: () => now,
    version: () => version,
  });
  expect(await real.verify(UNKNOWN_USER_HASH, 'unknown user', 'mallory')).toBe(true);
  expect(await real.verify(UNKNOWN_USER_HASH, 'unknown user', 'mallory')).toBe(true);
  expect(checks).toBe(2);
});
