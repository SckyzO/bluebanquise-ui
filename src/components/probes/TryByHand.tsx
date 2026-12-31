import { StepTitle } from './StepTitle';

/**
 * Step 3 for a probe of the pack that BBUI cannot try: `why`, and the way by hand. `why` is null while
 * Supervision is asked what it can run.
 */
export function TryByHand({ why }: { why: string | null }) {
  return (
    <div className="flex flex-col gap-3">
      <StepTitle n={3} title="Try it" />
      <p className="text-sm text-(--color-text-secondary)">
        {why === null
          ? 'Asking Supervision what it can run…'
          : `${why} To try it: put one host in maintenance, add the probe for it, apply the role, then use Probe now. If it fails, take the lines out and apply the role again before you end the maintenance.`}
      </p>
    </div>
  );
}
