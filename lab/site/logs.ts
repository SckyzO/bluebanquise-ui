import type { SimLog, World } from '../../src/sim/world';

// The host lines the world logs, followed as they come, for the site to send to syslog.

/**
 * A follower of the world's host log. Each call gives the lines that came after the last one given,
 * oldest first: all the lines held, when that one has left the capped log. The lines already there
 * at creation are the run's past, never given; so are those of a world that `world()` gives in
 * place of the one followed, a reset's, when the follower first sees it.
 */
export function createLogFollower(world: () => World): () => SimLog[] {
  let followed = world();
  // The newest line given or passed over: the log is oldest first.
  let last = followed.logs[followed.logs.length - 1];
  return () => {
    const current = world();
    if (current !== followed) {
      followed = current;
      last = current.logs[current.logs.length - 1];
      return [];
    }
    const logs = followed.logs;
    const seen = last === undefined ? -1 : logs.lastIndexOf(last);
    const fresh = seen < 0 ? logs.slice() : logs.slice(seen + 1);
    if (fresh.length === 0) return [];
    last = fresh[fresh.length - 1];
    return fresh;
  };
}
