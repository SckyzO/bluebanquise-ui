import { Button, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef } from 'react';
import { focusHeading } from '../../app/focus';
import { useRole } from '../../app/role';
import { DIRECT_ASKS, requestOf } from '../../components/actionAsks';
import { badgeLabel } from '../../components/badgeLabel';
import { slurmCellState } from '../../components/mapLayers';
import { Panel } from '../../components/Panel';
import { NoDataYet } from '../../components/NoDataYet';
import { SlurmStateBadge } from '../../components/SlurmStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Duration, Moment, NodeSet, Nothing } from '../../components/table/cells';
import { useRunAction } from '../../components/useRunAction';
import { formatDuration } from '../../data/age';
import type { Host, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { selectNodesState, STALE } from './selectors';
import { countSlurm } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;
const nameOf = (h: Host) => h.name;

const RESUME = 'Resume ';
/** The Resume buttons of the table, or of its cards on a phone, in the order they are drawn. */
const resumesIn = (list: Element) =>
  [...list.querySelectorAll('button')].filter((b) =>
    b.getAttribute('aria-label')?.startsWith(RESUME)
  );

/**
 * The nodes Slurm keeps out of production, with its reason, how long ago, and a way back where the
 * user can act.
 */
export function OutOfProduction() {
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const { waiting, stale, notRead } = useSnapshot(selectNodesState);
  const run = useRunAction();
  const { user, canAct } = useRole();
  const rows = useMemo(
    () =>
      hosts
        .filter((h) => h.slurm === 'drain' || h.slurm === 'down')
        .sort(
          (a, b) => +(b.slurm === 'down') - +(a.slurm === 'down') || (a.name < b.name ? -1 : 1)
        ),
    [hosts]
  );
  const resuming = useMemo(() => countSlurm(hosts).resuming, [hosts]);
  // A Resume takes its node out of the table, and the button it was pressed with goes with it: the
  // focus moves to the Resume of the first row after it that is still there, in the order the reader
  // has put them in, else to the last one, or to the heading of the panel if there is none.
  const panel = useRef<HTMLDivElement>(null);
  const resumed = useRef<{ after: string[]; button: HTMLElement; list: Element } | null>(null);
  useEffect(() => {
    const pending = resumed.current;
    if (pending === null || panel.current === null) return;
    if (pending.button.isConnected) {
      // Its row is still there: wait for it to go, unless the focus has moved on.
      if (document.activeElement !== pending.button) resumed.current = null;
      return;
    }
    resumed.current = null;
    if (document.activeElement !== document.body) return;
    const left = pending.list.isConnected ? resumesIn(pending.list) : [];
    const byName = new Map(left.map((b) => [b.getAttribute('aria-label'), b]));
    const next = pending.after.find((name) => byName.has(name));
    const button = next === undefined ? left.at(-1) : byName.get(next);
    if (button) button.focus();
    else focusHeading(panel.current.querySelector('h2'));
  }, [rows]);
  const resume = useCallback(
    (name: string) => (
      <Button
        size="xs"
        variant="secondary"
        icon={CirclePlay}
        // No higher than the line it is on: its row is as high as one without it.
        className="-my-1"
        aria-label={`${RESUME}${name}`}
        onClick={({ currentTarget: button }) => {
          if (!run(`Resume ${name}`, requestOf(DIRECT_ASKS.resume, [name], user))) return;
          const list = button.closest('table, ul');
          if (!list) return;
          const drawn = resumesIn(list);
          const after = drawn
            .slice(drawn.indexOf(button) + 1)
            .map((b) => b.getAttribute('aria-label')!);
          resumed.current = { after, button, list };
        }}
      >
        Resume
      </Button>
    ),
    [run, user]
  );
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'node',
        label: 'Node',
        width: '7.5rem',
        render: (h) => <NodeSet hosts={[h.name]} />,
        sortable: true,
        sortValue: nameOf,
      },
      {
        key: 'state',
        label: 'State',
        width: '9.375rem',
        render: (h) => <SlurmStateBadge host={h} state={slurmCellState(h)} />,
        sortable: true,
        sortValue: (h) => badgeLabel('slurm', slurmCellState(h)),
      },
      {
        key: 'since',
        label: 'Since',
        width: '9.25rem',
        align: 'end',
        render: (h) => <Moment at={h.slurmReasonAt} now={now} />,
        sortable: true,
        sortValue: (h) => h.slurmReasonAt,
      },
      {
        key: 'for',
        label: 'For',
        width: '6.25rem',
        align: 'end',
        render: (h) => <Duration ms={h.slurmReasonAt === null ? null : now - h.slurmReasonAt} />,
        sortable: true,
        // Ascending, the shortest first.
        sortValue: (h) => (h.slurmReasonAt === null ? null : -h.slurmReasonAt),
      },
      {
        key: 'reason',
        label: 'Reason',
        minWidth: '12rem',
        render: (h) =>
          h.slurmReason === '' ? <Nothing word="none" /> : <Cut text={h.slurmReason} />,
        sortable: true,
        sortValue: (h) => h.slurmReason || null,
      },
      ...(!canAct
        ? []
        : [
            {
              key: 'resume',
              label: <span className="sr-only">Resume</span>,
              width: '7.5rem',
              align: 'end' as const,
              render: (h: Host) => resume(h.name),
            },
          ]),
    ],
    [now, canAct, resume]
  );
  const phone = useCallback(
    (h: Host) => ({
      first: (
        <>
          <span className="flex items-center gap-2">
            <NodeSet hosts={[h.name]} />
            <SlurmStateBadge host={h} state={slurmCellState(h)} />
          </span>
          {canAct && resume(h.name)}
        </>
      ),
      second: [h.slurmReasonAt === null ? '' : formatDuration(now - h.slurmReasonAt), h.slurmReason]
        .filter((fact) => fact !== '')
        .join(' · ') || <Nothing word="unknown" />,
    }),
    [now, canAct, resume]
  );
  return (
    <div ref={panel}>
      <Panel
        title="Out of production"
        sub="Drained and down nodes, with the reason Slurm keeps and when it set it."
        flush={waiting === null}
      >
        {waiting !== null ? (
          <NoDataYet waiting={waiting} />
        ) : (
          <AppTable
            place="card"
            aria-label="Out of production in Slurm"
            rows={rows}
            columns={columns}
            phone={phone}
            rowKey={nameOf}
            // Old data cannot say that no node is out.
            emptyTitle={
              stale ? STALE : resuming > 0 ? `${resuming} resuming` : 'Every node is in production'
            }
            emptyDescription={
              stale
                ? (notRead ?? 'No node can be called in production from old data.')
                : 'No node is drained or down in Slurm.'
            }
          />
        )}
      </Panel>
    </div>
  );
}
