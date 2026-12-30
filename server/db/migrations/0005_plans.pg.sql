-- The planned maintenances, and what the worker has done of them. Every time is in ms, UTC.

-- `id` comes from the code: the reason that signs a drain has it, and its length is checked before
-- the plan is written. `cancelled_at` is null but for a cancelled plan, whose end stays as planned.
-- `drain_ran` and `is_returning` are 0 or 1. `drain_ended_at` is when the drain step closed, and
-- `returning_at` when the return opened, kept once the plan is over: both null before, on BBUI's
-- clock. `freed_at` is when another plan that shares a node was last over, with nothing left to give
-- back, null before, on the same clock: a drain or a start that waited for it is late from there.
-- `step` is the step under way, null for none, and `step_at` when it began. `slurm_until` is when the
-- plan's last Slurm job ended, on the pack's clock, or BBUI's own time when the job left no result;
-- null before one.
CREATE TABLE plans (
  id BIGINT NOT NULL PRIMARY KEY,
  kind TEXT NOT NULL,
  reason TEXT NOT NULL,
  assignee TEXT NOT NULL,
  author TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  drain_at BIGINT NOT NULL,
  starts_at BIGINT NOT NULL,
  ends_at BIGINT NOT NULL,
  state TEXT NOT NULL,
  cancelled_at BIGINT,
  drain_ran BIGINT NOT NULL,
  drain_ended_at BIGINT,
  freed_at BIGINT,
  is_returning BIGINT NOT NULL,
  returning_at BIGINT,
  step TEXT,
  step_at BIGINT,
  slurm_until BIGINT
);

-- The hosts of a plan, in the order of `position`. 0 or 1: whether the plan drained the host, put it
-- in maintenance, failed on it, and holds it at its end. `job` is the pack's job of the host, kept
-- until the host is decided: a probe's is compared with the last pass after the job has ended.
-- `note` is why the host failed or was left, kept until an entry says it: for a return, the plan's
-- last one.
CREATE TABLE plan_hosts (
  plan_id BIGINT NOT NULL REFERENCES plans (id),
  position BIGINT NOT NULL,
  host TEXT NOT NULL,
  drained BIGINT NOT NULL,
  maintained BIGINT NOT NULL,
  failed BIGINT NOT NULL,
  held BIGINT NOT NULL,
  job TEXT,
  note TEXT,
  PRIMARY KEY (plan_id, host)
);

-- The plan of an entry: null but for a plan's own.
ALTER TABLE entries ADD COLUMN plan_id BIGINT REFERENCES plans (id);

-- When Slurm's pack last answered, on BBUI's clock; null before it ever did. It is written once an
-- hour at most, so the pack may have answered up to an hour later. A pack that is not found, and
-- answered a few days ago, is not one that the site does without: no maintenance starts without its
-- drain.
ALTER TABLE worker ADD COLUMN slurm_seen_at BIGINT;
