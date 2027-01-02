import { Tabs } from '@sckyzo/cosmos-react';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { DemoBadge } from '../components/DemoBadge';
import { NewsBanner } from '../components/news/NewsBanner';
import { NewsCounter } from '../components/news/NewsCounter';
import { NoteDialog } from '../components/NoteDialog';
import { OperatorButton } from '../components/OperatorButton';
import { useConfig } from '../config';
import { countText } from '../data/clusterSize';
import { selectSnapshot, useSnapshot, useSource } from '../data/source';
import { JournalTab } from './operations/JournalTab';
import { NowTab } from './operations/NowTab';
import { nowParams, tabOf, withTab, type OperationsTab } from './operations/params';
import { PlanDialog } from './operations/PlanDialog';
import { upcomingPlans } from './operations/planned';
import { PlannedTab } from './operations/PlannedTab';
import { useOperations } from './operations/useOperations';
import { ACTION_ICONS } from '../components/actionIcons';
import { PageHead } from '../components/PageHead';
import { PageFrame } from '../components/PageFrame';

export function Operations() {
  const { clusterName } = useConfig();
  const { user, role, canWrite } = useRole();
  const { can } = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'), can);
  const { sinceVisit, groupby } = nowParams(params, can);
  // Now's data, read once per snapshot on every tab: the tab's badge and the news need it too.
  const ops = useOperations(sinceVisit ? 'visit' : 'today', groupby);
  // The issues, Detected and Assigned: all of them, whatever window the counters count.
  const issues = ops.items.filter((item) => item.kind === 'issue').length;
  // No zero while what counts them has no fresh data, as the counters.
  const badge = issues === 0 && ops.waiting.detected ? undefined : issues;
  // The plans scheduled or running in the next 7 days, as the tab's list shows them.
  const planned = upcomingPlans(snapshot.board.plans, snapshot.now).length;
  // A tab change replaces the entry and keeps the other parameters, as the host page does.
  const setTab = useCallback(
    (next: OperationsTab) => setParams((current) => withTab(current, next), { replace: true }),
    [setParams]
  );
  const [noting, setNoting] = useState(false);
  const [planning, setPlanning] = useState(false);
  // A role that cannot write closes an open dialog and sends nothing. Set while rendering, so the
  // dialog does not come back if the role does.
  if (noting && !canWrite) setNoting(false);
  if (planning && !canWrite) setPlanning(false);
  // Where the plan dialog gives the focus back, read as it closes: its button, while it can take it.
  const planButton = useRef<HTMLButtonElement>(null);
  const planOpener = useMemo<RefObject<HTMLElement | null>>(
    () => ({
      get current() {
        const button = planButton.current;
        return button !== null && button.isConnected && !button.disabled ? button : null;
      },
      set current(_) {},
    }),
    []
  );

  // No number of hosts before the host list has answered: a 0 would be one.
  const cluster =
    snapshot.reads.inventory.asOf === null
      ? clusterName
      : `${clusterName}, ${countText(snapshot.hosts.length)} hosts`;

  return (
    <PageFrame>
      <PageHead
        title="Operations"
        description={`${cluster}. You are ${user} (${role}).`}
        badge={
          <>
            <NewsCounter now={ops} />
            <DemoBadge what="assignments, notes, the journal and the plans" />
          </>
        }
        actions={
          can.plans && (
            <OperatorButton
              ref={planButton}
              variant="secondary"
              icon={ACTION_ICONS.plan}
              onClick={() => setPlanning(true)}
            >
              Plan a maintenance…
            </OperatorButton>
          )
        }
        main={
          <OperatorButton
            variant="primary"
            icon={ACTION_ICONS.note}
            onClick={() => setNoting(true)}
          >
            Add a note…
          </OperatorButton>
        }
      />
      <NewsBanner now={ops} />
      <Tabs value={tab} onChange={(next) => setTab(tabOf(next, can))}>
        <Tabs.List>
          <Tabs.Trigger value="now" badge={badge}>
            Now
          </Tabs.Trigger>
          <Tabs.Trigger value="journal">Journal</Tabs.Trigger>
          {can.plans && (
            <Tabs.Trigger value="planned" badge={planned}>
              Planned
            </Tabs.Trigger>
          )}
        </Tabs.List>
        <Tabs.Panel value="now">
          <NowTab ops={ops} />
        </Tabs.Panel>
        <Tabs.Panel value="journal">
          <JournalTab />
        </Tabs.Panel>
        {can.plans && (
          <Tabs.Panel value="planned">
            <PlannedTab />
          </Tabs.Panel>
        )}
      </Tabs>
      {noting && canWrite && <NoteDialog onClose={() => setNoting(false)} />}
      {planning && canWrite && (
        <PlanDialog at={null} onClose={() => setPlanning(false)} returnFocus={planOpener} />
      )}
    </PageFrame>
  );
}
