// `supervision: <checks>` is what the README of the Supervision role has on_fail write. A site may
// sign it as the Slurm pack signs a person's drain instead, `[supervision] <checks>`.
const BY_SUPERVISION = /^(?:supervision:|\[supervision\])\s*(.*)$/s;

/** What Supervision wrote as a Slurm reason, without its name; null when the reason is not its own. */
export const supervisionReason = (reason: string): string | null =>
  BY_SUPERVISION.exec(reason)?.[1] ?? null;
