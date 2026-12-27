import type { LoginLimit } from './users';

// The failed logins of each client, as `webui_auth` counts them (`throttled`, `record_failure`). A
// user name is never refused: anyone could then lock an admin out.

/** The clients followed at most: past that, the one whose failures began first is forgotten. */
export const MAX_CLIENTS = 10_000;

/** The client has failed too many logins: this one was not checked. */
export class Throttled extends Error {
  constructor(
    readonly client: string,
    /** How long until its next try. */
    readonly seconds: number
  ) {
    super(`Too many failed logins from ${client}, try again in ${seconds} seconds`);
  }
}

type FailuresDeps = {
  limit(): LoginLimit;
  /** A clock that nobody sets back, in ms. */
  now(): number;
  log(line: string): void;
};

/** `client` is an address, or null when it is not known: such logins have no limit. */
export type Failures = {
  /** Throws `Throttled` while the client has to wait. */
  refuse(client: string | null): void;
  /** Counts one failed login. */
  record(client: string | null): void;
};

export function createFailures({ limit, now, log }: FailuresDeps): Failures {
  /**
   * When the last logins of each client failed, oldest first, `maxFailures` at most. The times and
   * nothing else: a name may be as long as a header, or be a password typed in the wrong field.
   */
  const failed = new Map<string, number[]>();
  let saidUnknown = false;

  /** Those of the window. The older ones are dropped. */
  function recent(client: string, windowMs: number): number[] {
    const since = now() - windowMs;
    const times = (failed.get(client) ?? []).filter((time) => time > since);
    if (times.length === 0) failed.delete(client);
    else failed.set(client, times);
    return times;
  }

  /** The seconds the client has to wait, or 0. */
  function waitOf(client: string): number {
    const { maxFailures, failureWindow } = limit();
    const times = recent(client, failureWindow * 1000);
    // Free again once enough failures have left the window.
    const oldest = times.at(-maxFailures);
    return oldest === undefined ? 0 : Math.ceil((oldest - now()) / 1000 + failureWindow);
  }

  return {
    refuse(client) {
      if (client === null) return;
      const seconds = waitOf(client);
      if (seconds > 0) throw new Throttled(client, seconds);
    },

    record(client) {
      if (client === null) {
        if (!saidUnknown) {
          saidUnknown = true;
          log(
            'A login failed with no client address in X-Forwarded-For: BBUI does not limit the failed logins of such requests. If they come from the proxy, have it add the address'
          );
        }
        return;
      }
      const { maxFailures, failureWindow } = limit();
      const wasRefused = waitOf(client) > 0;
      const times = [...(failed.get(client) ?? []), now()].slice(-maxFailures);
      failed.set(client, times);
      if (failed.size > MAX_CLIENTS) failed.delete(failed.keys().next().value!);
      // Two checks may end on the last failure allowed: one line.
      if (times.length < maxFailures || wasRefused) return;
      log(
        `Too many failed logins from ${client}: ${maxFailures} within ${failureWindow} s, refused for now`
      );
    },
  };
}
