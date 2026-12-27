import { PageHeader, Tabs } from '@sckyzo/cosmos-react';
import { MessageSquare, Wrench } from 'lucide-react';
import { useCallback, useMemo, useRef, useState, type RefObject } from 'react';
import { useSearchParams } from 'react-router';
import { useRole } from '../app/role';
import { DemoBadge } from '../components/DemoBadge';
import { NoteDialog } from '../components/NoteDialog';
import { OperatorButton } from '../components/OperatorButton';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot, useSource } from '../data/source';
import { HandoverBand } from './operations/HandoverBand';
import { handoverOf } from './operations/handover';
import { JournalTab } from './operations/JournalTab';
import { NowTab } from './operations/NowTab';
import { nowParams, tabOf, withTab, type OperationsTab } from './operations/params';
import { PlanDialog } from './operations/PlanDialog';
import { upcomingPlans } from './operations/planned';
import { PlannedTab } from './operations/PlannedTab';
import { useOperations } from './operations/useOperations';

const selectSnapshot = (s: Snapshot) => s;

export function Operations() {
  const { clusterName } = useConfig();
  const { user, role, canRead, canWrite } = useRole();
  const { can } = useSource();
  const snapshot = useSnapshot(selectSnapshot);
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params.get('tab'), can);
  const { sinceVisit, groupby } = nowParams(params, can);
  // Now's data, read once per snapshot on every tab: the tab's badge and the band need it too.
  const ops = useOperations(sinceVisit ? 'visit' : 'today', groupby);
  // Read again with every snapshot, so the band clears as soon as Mark as read moves the visit.
  const handover = useMemo(
    () => handoverOf(ops.items, ops.board, snapshot),
    [ops.items, ops.board, snapshot]
  );
  // The issues, Detected and Taken: all of them, whatever window the counters count.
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
      : `${clusterName}, ${snapshot.hosts.length} hosts`;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Operations"
        description={`${cluster}. You are ${user} (${role}).`}
        badge={can.store && <DemoBadge what="claims, notes, the journal and the plans" />}
        actions={
          can.store && (
            <>
              {can.plans && (
                <OperatorButton
                  needs="store"
                  ref={planButton}
                  variant="secondary"
                  icon={Wrench}
                  onClick={() => setPlanning(true)}
                >
                  Plan a maintenance
                </OperatorButton>
              )}
              <OperatorButton
                needs="store"
                variant="primary"
                icon={MessageSquare}
                onClick={() => setNoting(true)}
              >
                Add a note
              </OperatorButton>
            </>
          )
        }
      />
      {can.store ? (
        <>
          <HandoverBand
            handover={handover}
            canRead={canRead}
            missing={ops.waiting.detected ?? null}
          />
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
        </>
      ) : (
        // Now alone, as far from the header as a tab's panel is from its tabs.
        <div className="pt-5">
          <NowTab ops={ops} />
        </div>
      )}
      {noting && canWrite && <NoteDialog onClose={() => setNoting(false)} />}
      {planning && canWrite && (
        <PlanDialog at={null} onClose={() => setPlanning(false)} returnFocus={planOpener} />
      )}
    </div>
  );
}
