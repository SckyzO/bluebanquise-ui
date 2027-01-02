import { Button } from '@sckyzo/cosmos-react';
import { startTransition, Suspense, useRef, useState } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { useRole } from '../../app/role';
import type { ProbeScript } from '../../data/checks';
import type { HostDetail } from '../../data/model';
import { useSource } from '../../data/source';
import { DrawerSlot } from '../AppDrawer';
import type { ProbeDraft } from './form';
import { AddProbePanel, TestProbePanel } from './panels';
import { useProbeScripts } from './useProbeScripts';

type Opened = { scripts: readonly ProbeScript[] } | { draft: Partial<ProbeDraft> };

/**
 * The button of a host's probes, for an operator: "Test a probe…" where Supervision can run one alone
 * and BBUI may ask it, which leads to the panel that adds one; else "Add a probe…", on this host. A
 * viewer has neither, and asks nothing.
 */
export function HostProbeButton({
  host,
  supervision,
}: {
  host: string;
  supervision: HostDetail['supervision'];
}) {
  const { canRead } = useRole();
  const { can } = useSource();
  const { scripts, test, error } = useProbeScripts(canRead && can.testProbe);
  const [opened, setOpened] = useState<Opened | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  if (!canRead) {
    // For good: it must not open by itself when the reader is an operator again.
    if (opened !== null) setOpened(null);
    return null;
  }
  // Off until Supervision has answered: what a press opens must not change under the pointer.
  const isAsked = can.testProbe && scripts === null && error === null;
  const tests = isAsked || test;
  const close = () => setOpened(null);
  return (
    <>
      <Button
        ref={button}
        variant="secondary"
        icon={tests ? ACTION_ICONS.tryOut : ACTION_ICONS.add}
        disabled={isAsked}
        onClick={() =>
          setOpened(test && scripts !== null ? { scripts } : { draft: { hosts: [host] } })
        }
      >
        {tests ? 'Test a probe…' : 'Add a probe…'}
      </Button>
      <DrawerSlot of={opened}>
        {(panel) => (
          <Suspense>
            {'scripts' in panel ? (
              <TestProbePanel
                host={host}
                supervision={supervision}
                scripts={panel.scripts}
                onAdd={(probe, args) =>
                  // The panel stays until the code of the other is there.
                  startTransition(() => setOpened({ draft: { probe, args } }))
                }
                onClose={close}
                returnFocus={button}
              />
            ) : (
              <AddProbePanel draft={panel.draft} onClose={close} returnFocus={button} />
            )}
          </Suspense>
        )}
      </DrawerSlot>
    </>
  );
}
