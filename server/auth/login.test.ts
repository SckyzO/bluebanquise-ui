import { beforeEach, describe, expect, it } from 'vitest';
import { createFailures, Throttled } from './failures';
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
let readable: boolean;
let log: string[];
let cache: ReturnType<typeof createLoginCache>;
/** The cache, for a request whose client is not known. */
const verify = (hash: string, password: string, user: string) =>
  cache.verify(hash, password, user, null);

beforeEach(() => {
  readable = true;
  log = [];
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
    readable: () => readable,
    failures: createFailures({
      limit: () => ({ maxFailures: 3, failureWindow: 60 }),
      now: () => now,
      log: (line) => log.push(line),
    }),
  });
});

/** Ends the oldest check still running. */
function settle(ok: boolean): void {
  pending.shift()!.resolve(ok);
}

/** Logs jdoe in, so that the pass is remembered. */
async function pass(): Promise<void> {
  const login = verify('h', 'pw', 'jdoe');
  settle(true);
  expect(await login).toBe(true);
}

describe('a pass', () => {
  it('is remembered until it has not been used for 5 minutes', async () => {
    expect(LOGIN_TTL_MS).toBe(300_000);
    await pass();
    now += 300_000;
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('lasts as long as it is used', async () => {
    await pass();
    for (const minutes of [4, 8, 12]) {
      now = 1_000 + minutes * 60_000;
      expect(await verify('h', 'pw', 'jdoe')).toBe(true);
    }
    expect(calls).toBe(1);
    now += 299_999;
    expect(await verify('h', 'pw', 'jdoe')).toBe(true);
    expect(calls).toBe(1);
    now += 300_000;
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('keeps two users apart, even with the same password and hash', async () => {
    await pass();
    void verify('h', 'pw', 'akim');
    expect(calls).toBe(2);
  });

  it('says nothing of another password or another hash', async () => {
    await pass();
    void verify('h', 'other', 'jdoe');
    void verify('other', 'pw', 'jdoe');
    expect(calls).toBe(3);
  });

  it('is forgotten when the users change, even if it was just used', async () => {
    await pass();
    now += 240_000;
    expect(await verify('h', 'pw', 'jdoe')).toBe(true);
    version++;
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });
});

describe('a check that does not pass', () => {
  it('is never remembered when it fails', async () => {
    const wrong = verify('h', 'nope', 'jdoe');
    settle(false);
    expect(await wrong).toBe(false);
    void verify('h', 'nope', 'jdoe');
    expect(calls).toBe(2);
  });

  it('reaches everyone who waits when it throws, and is not remembered', async () => {
    const all = Array.from({ length: 3 }, () => verify('h', 'pw', 'jdoe'));
    const error = new Error('no thread');
    pending.shift()!.reject(error);
    expect(await Promise.allSettled(all)).toEqual(
      Array(3).fill({ status: 'rejected', reason: error })
    );
    expect(calls).toBe(1);
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });
});

describe('requests that arrive together', () => {
  it.each([true, false])('share one check that answers %s', async (ok) => {
    const all = Array.from({ length: 10 }, () => verify('h', 'pw', 'jdoe'));
    settle(ok);
    expect(await Promise.all(all)).toEqual(Array(10).fill(ok));
    expect(calls).toBe(1);
  });
});

describe('users that change during a check', () => {
  it('forgets a check that began before', async () => {
    const old = verify('h', 'pw', 'jdoe');
    version++;
    settle(true);
    expect(await old).toBe(true);
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
  });

  it('forgets it too when another login has seen the change first', async () => {
    const old = verify('h', 'pw', 'jdoe');
    version++;
    void verify('h', 'pw', 'akim');
    settle(true);
    expect(await old).toBe(true);
    void verify('h', 'pw', 'jdoe');
    expect(calls).toBe(3);
  });

  it('gives a later caller a check of its own', async () => {
    const before = verify('h', 'pw', 'jdoe');
    version++;
    const after = verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
    settle(true);
    expect(await before).toBe(true);
    // The old check ended; the new one still runs and is still shared.
    const joined = verify('h', 'pw', 'jdoe');
    expect(calls).toBe(2);
    settle(false);
    expect(await Promise.all([after, joined])).toEqual([false, false]);
  });
});

describe('many logins at once', () => {
  /** A script that tries `count` passwords, all wrong. */
  const flood = (count: number) =>
    Array.from({ length: count }, (_, i) => verify('h', `guess ${i}`, 'mallory'));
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
    expect(await verify('h', 'pw', 'jdoe')).toBe(true);
    await settleAll(false);
    await Promise.all(wrong);
  });

  it('are refused past the end of the line, with no check', async () => {
    const wrong = flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE);
    await expect(verify('h', 'pw', 'jdoe')).rejects.toBeInstanceOf(TooManyLogins);
    await settleAll(false);
    expect(await Promise.all(wrong)).toEqual(Array(wrong.length).fill(false));
    expect(calls).toBe(wrong.length);
  });

  it('share a check that is in line, even with the line full', async () => {
    const wrong = flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE);
    const last = verify('h', `guess ${wrong.length - 1}`, 'mallory');
    await settleAll(false);
    expect(await last).toBe(false);
    expect(calls).toBe(wrong.length);
  });

  it('leave the line empty behind them, for one refused before too', async () => {
    void Promise.allSettled(flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE));
    await expect(verify('h', 'pw', 'jdoe')).rejects.toBeInstanceOf(TooManyLogins);
    await settleAll(false);
    calls = 0;
    await pass();
    void Promise.allSettled(flood(LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE));
    expect(calls).toBe(1 + LOGIN_CHECKS_AT_ONCE);
    await expect(verify('h', 'one more', 'mallory')).rejects.toBeInstanceOf(TooManyLogins);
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

describe('a client that fails', () => {
  const A = '192.0.2.10';
  const B = '192.0.2.20';
  const tick = () => new Promise((done) => setImmediate(done));
  /** Fails `times` logins, one after the other, each with its own password. */
  async function fail(client: string, times: number, hash = 'h'): Promise<void> {
    for (let i = 0; i < times; i++) {
      const login = cache.verify(hash, `wrong ${i}`, 'jdoe', client);
      settle(false);
      expect(await login).toBe(false);
    }
  }
  const throttled = (client: string) => ({ client, seconds: 60 });

  it('gets no check any more after its last allowed failure, and others do', async () => {
    await fail(A, 3);
    await expect(cache.verify('h', 'pw', 'jdoe', A)).rejects.toMatchObject(throttled(A));
    expect(calls).toBe(3);
    void cache.verify('h', 'pw', 'jdoe', B);
    expect(calls).toBe(4);
  });

  it('is refused a login that is remembered too: a pass would tell the password', async () => {
    const good = cache.verify('h', 'pw', 'jdoe', A);
    settle(true);
    expect(await good).toBe(true);
    await fail(A, 3);
    await expect(cache.verify('h', 'pw', 'jdoe', A)).rejects.toBeInstanceOf(Throttled);
    const other = cache.verify('h', 'pw', 'jdoe', B);
    settle(true);
    expect(await other).toBe(true);
  });

  it('learns nothing from the logins that others had remembered, by a hundred tries at once', async () => {
    const work = cache.verify('h', 'pw', 'jdoe', B);
    settle(true);
    expect(await work).toBe(true);
    // The good one is the last of the hundred: it would pass at once, and the others wait.
    const tries = Array.from({ length: 100 }, (_, i) =>
      cache.verify('h', i === 99 ? 'pw' : `guess ${i}`, 'jdoe', A).catch((error: unknown) => error)
    );
    while (pending.length > 0) {
      settle(false);
      await tick();
    }
    const answers = await Promise.all(tries);
    expect(answers).not.toContain(true);
    expect(answers.at(-1)).toBeInstanceOf(Throttled);
    // Nor when it is checked: the one at work goes on without a check.
    calls = 0;
    expect(await cache.verify('h', 'pw', 'jdoe', B)).toBe(true);
    expect(calls).toBe(0);
  });

  it('fails too with a name that does not exist, even with the password of its hash', async () => {
    for (let i = 0; i < 3; i++) {
      const login = cache.verify(UNKNOWN_USER_HASH, 'unknown user', 'mallory', A);
      settle(true);
      expect(await login).toBe(true);
    }
    await expect(cache.verify('h', 'pw', 'jdoe', A)).rejects.toBeInstanceOf(Throttled);
  });

  it('fails once for the requests that share a check', async () => {
    for (let round = 0; round < 2; round++) {
      const all = Array.from({ length: 10 }, () => cache.verify('h', 'old', 'jdoe', A));
      settle(false);
      expect(await Promise.all(all)).toEqual(Array(10).fill(false));
    }
    expect(calls).toBe(2);
    void cache.verify('h', 'pw', 'jdoe', A);
    expect(calls).toBe(3);
  });

  it('shares no check with another client, so each fails for itself', async () => {
    const both = [A, B].map((client) => cache.verify('h', 'old', 'jdoe', client));
    expect(calls).toBe(2);
    settle(false);
    settle(false);
    expect(await Promise.all(both)).toEqual([false, false]);
    await fail(A, 2);
    await expect(cache.verify('h', 'pw', 'jdoe', A)).rejects.toBeInstanceOf(Throttled);
    void cache.verify('h', 'pw', 'jdoe', B);
    expect(calls).toBe(5);
  });

  it('gets no more checks for a hundred passwords sent at once', async () => {
    const all = Array.from({ length: 100 }, (_, i) =>
      cache.verify('h', `guess ${i}`, 'jdoe', A).catch((error: unknown) => error)
    );
    const other = cache.verify('h', 'pw', 'akim', B);
    // The other client's check comes fifth.
    for (let ended = 0; pending.length > 0; ended++) {
      settle(ended === 4);
      await tick();
    }
    // The third failure, one check that ran beside it, and the other client's.
    expect(calls).toBe(5);
    expect(await other).toBe(true);
    const answers = await Promise.all(all);
    expect(answers.filter((answer) => answer === false)).toHaveLength(4);
    expect(answers.filter((answer) => answer instanceof Throttled)).toHaveLength(96);
    expect(log).toHaveLength(1);
  });

  it('does not fail when a check passes, throws, or finds the line full', async () => {
    for (const password of ['a', 'b', 'c', 'd']) {
      const good = cache.verify('h', password, 'jdoe', A);
      settle(true);
      await good;
      const broken = cache.verify('h', `${password}?`, 'jdoe', A);
      pending.shift()!.reject(new Error('no thread'));
      await expect(broken).rejects.toThrow('no thread');
    }
    const wrong = Array.from({ length: LOGIN_CHECKS_AT_ONCE + LOGIN_QUEUE }, (_, i) =>
      verify('h', `guess ${i}`, 'mallory')
    );
    for (let i = 0; i < 5; i++) {
      await expect(cache.verify('h', 'pw', 'akim', A)).rejects.toBeInstanceOf(TooManyLogins);
    }
    while (pending.length > 0) {
      settle(false);
      await tick();
    }
    await Promise.all(wrong);
    void cache.verify('h', 'pw', 'akim', A);
    expect(pending).toHaveLength(1);
  });

  it('does not fail when users.yml could not be read as its check began', async () => {
    readable = false;
    for (let i = 0; i < 5; i++) {
      const login = cache.verify('h', `wrong ${i}`, 'jdoe', A);
      // Repaired meanwhile.
      readable = i % 2 === 0;
      settle(false);
      expect(await login).toBe(false);
      readable = false;
    }
    void cache.verify('h', 'pw', 'jdoe', A);
    expect(calls).toBe(6);
  });
});

it('limits nothing without a count of the failures', async () => {
  let checks = 0;
  const open = createLoginCache({
    verify: async () => {
      checks++;
      return false;
    },
    now: () => now,
    version: () => version,
    readable: () => true,
    failures: null,
  });
  for (let i = 0; i < 20; i++) await open.verify('h', `wrong ${i}`, 'jdoe', '192.0.2.10');
  expect(checks).toBe(20);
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
    readable: () => true,
    failures: null,
  });
  expect(await real.verify(UNKNOWN_USER_HASH, 'unknown user', 'mallory', null)).toBe(true);
  expect(await real.verify(UNKNOWN_USER_HASH, 'unknown user', 'mallory', null)).toBe(true);
  expect(checks).toBe(2);
});
