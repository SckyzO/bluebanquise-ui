import { Button, PageHeader, Tabs, Tooltip } from '@sckyzo/cosmos-react';
import { useCallback, useState } from 'react';
import { useSearchParams } from 'react-router';
import { USER, useRole } from '../app/role';
import { DemoBadge } from '../components/DemoBadge';
import { useConfig } from '../config';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { JournalTab } from './operations/JournalTab';
import { NoteDialog } from './operations/NoteDialog';
import { tabOf, withTab, type OperationsTab } from './operations/params';

const selectHostCount = (s: Snapshot) => s.hosts.length;

export function Operations() {
  const { clusterName } = useConfig();
  const { role, canAct } = useRole();
  const hostCount = useSnapshot(selectHostCount);
  const [params, setParams] = useSearchParams();
  const tab = tabOf(params);
  // A tab change replaces the entry and keeps the other parameters, as the host page does.
  const setTab = useCallback(
    (next: OperationsTab) => setParams((current) => withTab(current, next), { replace: true }),
    [setParams]
  );
  const [noting, setNoting] = useState(false);
  // A role that cannot write closes an open dialog and sends nothing. Set while rendering, so the
  // dialog does not come back if the role does.
  if (noting && !canAct) setNoting(false);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Operations"
        description={`${clusterName}, ${hostCount} hosts. You are ${USER} (${role}).`}
        meta={<DemoBadge what="claims, notes, the journal and the plans" />}
        actions={
          canAct ? (
            <Button variant="secondary" onClick={() => setNoting(true)}>
              Add a note
            </Button>
          ) : (
            <Tooltip content="Operator role needed.">
              <span tabIndex={0}>
                <Button variant="secondary" disabled>
                  Add a note
                </Button>
              </span>
            </Tooltip>
          )
        }
      />
      <Tabs value={tab} onChange={(next) => setTab(tabOf(new URLSearchParams({ tab: next })))}>
        <Tabs.List>
          <Tabs.Trigger value="journal">Journal</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Panel value="journal">
          <JournalTab />
        </Tabs.Panel>
      </Tabs>
      {noting && canAct && <NoteDialog onClose={() => setNoting(false)} />}
    </div>
  );
}
