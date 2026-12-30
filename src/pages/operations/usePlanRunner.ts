import type { PlanRunner } from '../../data/model';
import { useSource } from '../../data/source';
import { usePolledQuery } from '../../data/usePolledQuery';

/** The worker of BBUI beats every 10 s, and another server takes over within a minute. */
const REFRESH_MS = 30_000;

/** Whether BBUI runs the plans now, null until it has said. */
export function usePlanRunner(): PlanRunner | null {
  const source = useSource();
  const { value } = usePolledQuery(
    'plan-runner',
    0,
    false,
    null,
    ({ signal }) => source.queryPlanRunner(signal),
    () => null,
    REFRESH_MS
  );
  return value;
}
