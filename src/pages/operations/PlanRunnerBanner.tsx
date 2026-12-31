import { AlertBanner } from '@sckyzo/cosmos-react';
import { formatWhen, useTimeZone } from '../../app/time';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { isIdle } from './planned';
import { usePlanRunner } from './usePlanRunner';

const selectNow = (s: Snapshot) => s.now;

/** Above the calendar while BBUI runs no plan, with why. */
export function PlanRunnerBanner() {
  const runner = usePlanRunner();
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (runner === null || !isIdle(runner)) return null;
  const { fault } = runner;
  const why =
    fault === null
      ? 'No BBUI server is at work on them.'
      : `${fault.why.replace(/\.$/, '')}, since ${formatWhen(fault.since, now, timeZone)}.`;
  return (
    <AlertBanner intent="danger" title="BBUI does not run the plans at the moment">
      {why} A plan due now waits, and one more than 15 minutes late does not start on its own.
    </AlertBanner>
  );
}
