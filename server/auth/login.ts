import { createHash } from 'node:crypto';
import type { Failures } from './failures';
import { UNKNOWN_USER_HASH } from './hash';

// A page load sends a dozen requests at once, and each check of a password takes about 80 ms and
// 32 MiB: checks that pass are remembered for a while, and those that run together are shared. The
// others wait in a line of a limited length: a script that tries passwords must not take every thread.

export const LOGIN_TTL_MS = 300_000;

/** Half of the four threads of Node's pool: name lookups and slurmrestd's token file need some too. */
export const LOGIN_CHECKS_AT_ONCE = 2;

/**
 * How many checks wait behind those. Long, since a script that is refused at once comes back at once
 * and takes each place that frees up: with 32, forty connections were enough to keep new logins out.
 * At 80 ms each, two at a time, the last one still ends within 9 s, under the 10 s that a page gives
 * its first `/me` (src/app/session.ts). One that waits costs an open request, not yet its 32 MiB.
 */
export const LOGIN_QUEUE = 200;

/** The line is full: this login was not checked, and may well be a good one. */
export class TooManyLogins extends Error {
  constructor() {
    super('too many logins are being checked');
  }
}

type LoginCacheDeps = {
  verify(hash: string, password: string): Promise<boolean>;
  now(): number;
  /** Changes when the users do: everything known until then is forgotten. */
  version(): number;
  /** Whether `users.yml` can be read: if not, a good login may fail, and none counts as failed. */
  readable(): boolean;
  /** The failed logins of each client, or null to limit none. */
  failures: Failures | null;
};

/**
 * What a login is known by, so that no password stays in memory as it was typed. Each client has its
 * own: a remembered login passes at once where a wrong one waits in the line, so shared, it would
 * tell a client the password of somebody at work before one of its tries had failed. And a check
 * that is refused in the line is refused to all who share it.
 */
function keyOf(hash: string, password: string, user: string, client: string | null): string {
  return createHash('sha256')
    .update(JSON.stringify([user, password, hash, client]))
    .digest('hex');
}

/** Runs what it is given in the order it comes, or throws `TooManyLogins`. */
function createLine(): <T>(check: () => Promise<T>) => Promise<T> {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async (check) => {
    if (running < LOGIN_CHECKS_AT_ONCE) running++;
    else if (waiting.length < LOGIN_QUEUE) await new Promise<void>((go) => waiting.push(go));
    else throw new TooManyLogins();
    try {
      return await check();
    } finally {
      // The next one takes this place, so nobody who comes meanwhile passes before it.
      const next = waiting.shift();
      if (next) next();
      else running--;
    }
  };
}

/**
 * A `verify` that remembers the logins that pass, until they have not been used for `LOGIN_TTL_MS`.
 * Rejects with `TooManyLogins`, and with `Throttled` for a client that has failed too many logins.
 */
export function createLoginCache(deps: LoginCacheDeps): {
  /** `client` is who asks, by address, or null when it is not known. */
  verify(hash: string, password: string, user: string, client: string | null): Promise<boolean>;
} {
  const { failures } = deps;
  /** When each login that passed stops being remembered, unless it is used before. */
  const passed = new Map<string, number>();
  const running = new Map<string, Promise<boolean>>();
  const inLine = createLine();
  let version = deps.version();

  function remember(key: string): void {
    const now = deps.now();
    for (const [other, until] of passed) if (until <= now) passed.delete(other);
    passed.set(key, now + LOGIN_TTL_MS);
  }

  return {
    async verify(hash, password, user, client) {
      // Before the logins remembered: they would tell a client that is refused a good password.
      failures?.refuse(client);
      const began = deps.version();
      if (began !== version) {
        passed.clear();
        running.clear(); // those who wait still get their answer, nobody new joins them
        version = began;
      }
      const key = keyOf(hash, password, user, client);
      const until = passed.get(key);
      if (until !== undefined && deps.now() < until) {
        // Whoever is at work stays out of the line, however long it stays full.
        passed.set(key, deps.now() + LOGIN_TTL_MS);
        return true;
      }
      const shared = running.get(key);
      if (shared) return shared;

      const readable = deps.readable();
      const check = inLine(async () => {
        // Again: a hundred passwords sent at once all came before the first one failed.
        failures?.refuse(client);
        const ok = await deps.verify(hash, password);
        // Here, before the next one in line, and once for all who share this check.
        if (readable && !(ok && hash !== UNKNOWN_USER_HASH)) failures?.record(client);
        return ok;
      });
      running.set(key, check);
      try {
        const ok = await check;
        // The password of UNKNOWN_USER_HASH is public and passes for any name that does not exist.
        // Remembered, its second try would answer at once and tell which names exist, and anyone
        // could fill the map.
        if (ok && hash !== UNKNOWN_USER_HASH && deps.version() === began) remember(key);
        return ok;
      } finally {
        // After a change of the users, the key may already belong to a newer check.
        if (running.get(key) === check) running.delete(key);
      }
    },
  };
}
