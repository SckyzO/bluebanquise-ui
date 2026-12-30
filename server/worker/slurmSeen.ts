// Keeps when Slurm's pack last answered. After a restart, a pack that is not found looks as one that
// the site does without: this time tells them apart (`createNodeReader`).
import type { Lease } from './lease';
import type { WorkerStep } from './worker';

/** How old the time in the store gets before it is written again, ms. */
const SAVE_EVERY_MS = 60 * 60_000;

type Deps = {
  lease: Pick<Lease, 'asLeader'>;
  /** When the pack last answered this server, ms; null before. */
  answeredAt(): number | null;
};

export function createSlurmSeenStep({ lease, answeredAt }: Deps): WorkerStep {
  /** What the store has, as far as this server knows. */
  let saved: number | null = null;

  return async () => {
    const at = answeredAt();
    // A time ahead of the clock, which was set back since, is not a recent one.
    const isRecent = (seen: number | null) =>
      at !== null && seen !== null && Math.abs(at - seen) < SAVE_EVERY_MS;
    if (at === null || isRecent(saved)) return;
    saved = await lease.asLeader(async (rows) => {
      const seen = await rows.slurmSeen();
      if (isRecent(seen)) return seen;
      await rows.setSlurmSeen(at);
      return at;
    });
  };
}
