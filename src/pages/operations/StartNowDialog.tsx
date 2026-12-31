import { Modal } from '@sckyzo/cosmos-react';
import { useEffect } from 'react';
import { focusIfLost } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import { breakable } from '../../components/breakable';
import { formatDuration } from '../../data/age';
import type { Plan, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { isIdle, nodeCount, planName, shortSet, startNowText } from './planned';
import { usePlanRunner } from './usePlanRunner';

const selectNow = (s: Snapshot) => s.now;

/** The question before a plan that was missed starts: what BBUI does at once, and until when. */
export function StartNowDialog({
  plan,
  onClose,
  onConfirm,
}: {
  plan: Plan;
  onClose(): void;
  onConfirm(): void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  const runner = usePlanRunner();
  const set = shortSet(plan);
  // Its opener goes with the plan it starts: the page's heading takes the focus, not <body>.
  useEffect(() => focusIfLost, []);
  return (
    <Modal.Alert
      open
      intent="warning"
      layout="horizontal"
      title={`Start "${planName(plan)}" now`}
      // On a phone, this layout has no padding beside the text.
      message={
        <span className="block px-4 wrap-anywhere sm:px-0">
          {set !== null && (
            <>
              <span className="font-mono">{breakable(set)}</span>,{' '}
            </>
          )}
          {nodeCount(plan.hosts.length)}: {startNowText(plan)} The end stays at{' '}
          {formatWhen(plan.endsAt, now, timeZone)}, in {formatDuration(plan.endsAt - now)}.
          {runner !== null &&
            isIdle(runner) &&
            ' BBUI does not run the plans at the moment: this one waits for it, 15 minutes at most.'}
        </span>
      }
      cancelLabel="Not now"
      labels={{ confirm: 'Start now' }}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  );
}
