// The plans that were due while BBUI could not start them, one banner each, above Now and above the
// calendar: a person starts one or cancels it. A viewer reads the same, and has nothing to press.
import { AlertBanner, Button } from '@sckyzo/cosmos-react';
import { useEffect, useState } from 'react';
import { focusIfLost } from '../../app/focus';
import { useRole } from '../../app/role';
import { formatWhen, useTimeZone } from '../../app/time';
import { breakable } from '../../components/breakable';
import { useStoreQueue } from '../../components/useStoreWrite';
import type { Plan, Snapshot } from '../../data/model';
import { namesText } from '../../data/nodeset';
import { useSnapshot, useSource } from '../../data/source';
import { drainedText, dueAt, nodeCount, planName, shortSet, upcomingPlans } from './planned';
import { StartNowDialog } from './StartNowDialog';

const selectPlans = (s: Snapshot) => s.board.plans;
const selectNow = (s: Snapshot) => s.now;

export function NotStarted({ onOpen }: { onOpen(id: string): void }) {
  const plans = useSnapshot(selectPlans);
  const now = useSnapshot(selectNow);
  const { canWrite, user } = useRole();
  const { store } = useSource();
  const queue = useStoreQueue();
  const waiting = upcomingPlans(plans, now).filter((p) => p.state === 'waiting');
  const [askedId, setAsked] = useState<string | null>(null);
  const asked = waiting.find((p) => p.id === askedId);
  // The role was lost, or somebody else started the plan or cancelled it. Set while rendering, so
  // that the question does not come back.
  if (askedId !== null && (asked === undefined || !canWrite)) setAsked(null);

  return (
    <>
      {waiting.map((plan) => (
        <NotStartedBanner
          key={plan.id}
          plan={plan}
          onOpen={() => onOpen(plan.id)}
          onStart={canWrite ? () => setAsked(plan.id) : null}
        />
      ))}
      {asked !== undefined && canWrite && (
        <StartNowDialog
          plan={asked}
          onClose={() => setAsked(null)}
          onConfirm={() => {
            setAsked(null);
            const done = `Starting now: ${namesText(asked.hosts)}`;
            void queue(`start ${asked.id}`, done, () => store.startPlan(asked.id, user));
          }}
        />
      )}
    </>
  );
}

function NotStartedBanner({
  plan,
  onOpen,
  onStart,
}: {
  plan: Plan;
  onOpen(): void;
  onStart: (() => void) | null;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  // Once started, it goes with the button that has the focus.
  useEffect(() => focusIfLost, []);
  const buttons = (
    <>
      <Button size="sm" variant="secondary" onClick={onOpen}>
        Open the plan
      </Button>
      {onStart !== null && (
        <Button size="sm" variant="secondary" onClick={onStart}>
          Start now…
        </Button>
      )}
    </>
  );
  const set = shortSet(plan);
  const end = formatWhen(plan.endsAt, now, timeZone);
  return (
    <AlertBanner
      intent="warning"
      title={`${planName(plan)} did not start`}
      bodyAs="div"
      // On a phone they go under the text, which would have no width left.
      action={<span className="hidden gap-2 sm:flex">{buttons}</span>}
    >
      <span className="wrap-anywhere">
        It was due at {formatWhen(dueAt(plan), now, timeZone)} on{' '}
        {/* With no reason, the title names them. */}
        {plan.reason !== null && set !== null && (
          <>
            <span className="font-mono">{breakable(set)}</span>,{' '}
          </>
        )}
        {nodeCount(plan.hosts.length)}, for {plan.assignee}. {drainedText(plan)}{' '}
        {onStart === null
          ? `BBUI cancels it at its end, ${end}, unless an operator starts it.`
          : `Start it, or cancel it, before its end at ${end}.`}
      </span>
      <span className="mt-3 flex flex-wrap gap-2 sm:hidden">{buttons}</span>
    </AlertBanner>
  );
}
