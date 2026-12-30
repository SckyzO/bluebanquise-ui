import { Button, SegmentedControl, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { OUT_CHOICE_KEY, useKeptChoice } from '../../app/keptChoice';
import { useRole } from '../../app/role';
import { badgeLabel } from '../../components/badgeLabel';
import { slurmCellState } from '../../components/mapLayers';
import { Panel } from '../../components/Panel';
import { NoDataYet } from '../../components/NoDataYet';
import { SlurmStateBadge } from '../../components/SlurmStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Duration, Moment, NodeSet, Nothing } from '../../components/table/cells';
import { useConfig } from '../../config';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
import type { Host, Snapshot } from '../../data/model';
import { slurmOut } from '../../data/production';
import { useSnapshot } from '../../data/source';
import { useSizeClass } from '../../data/useSizeClass';
import { ByReason } from './ByReason';
import { reasonRows } from './reasons';
import { selectNodesState, STALE } from './selectors';
import { countSlurm } from './stats';
import { RESUME, useResume } from './useResume';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;
const nameOf = (h: Host) => h.name;

type Empty = { emptyTitle: string; emptyDescription: string };

/** A row per node, with its reason, how long ago, and a way back where the user can act. */
function ByNode({
  hosts,
  heading,
  ...empty
}: {
  /** The nodes out of production. */
  hosts: Host[];
  heading: RefObject<HTMLHeadingElement | null>;
} & Empty) {
  const now = useSnapshot(selectNow);
  const { canAct } = useRole();
  const rows = useMemo(
    () =>
      [...hosts].sort(
        (a, b) => +(b.slurm === 'down') - +(a.slurm === 'down') || (a.name < b.name ? -1 : 1)
      ),
    [hosts]
  );
  const send = useResume(rows, heading);
  const resume = useCallback(
    (name: string) => (
      <Button
        size="xs"
        variant="secondary"
        icon={CirclePlay}
        // No higher than the line it is on: its row is as high as one without it.
        className="-my-1"
        aria-label={`${RESUME}${name}`}
        onClick={(e) => send(name, e.currentTarget)}
      >
        Resume
      </Button>
    ),
    [send]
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
    <AppTable
      place="card"
      aria-label="Out of production in Slurm"
      rows={rows}
      columns={columns}
      phone={phone}
      rowKey={nameOf}
      {...empty}
    />
  );
}

type View = 'node' | 'reason';
const OPTIONS: { value: View; label: string }[] = [
  { value: 'node', label: 'By node' },
  { value: 'reason', label: 'By reason' },
];
const VIEWS = OPTIONS.map(({ value }) => value);

/** "409 nodes, by reason. Open a line for its nodes, or pick them for the form." */
function reasonsSub(nodes: number, canPick: boolean): string {
  if (nodes === 0) return 'Drained and down nodes, by reason.';
  const open = `Open a line for its nodes${canPick ? ', or pick them for the form' : ''}.`;
  return `${countText(nodes)} ${nodes === 1 ? 'node' : 'nodes'}, by reason. ${open}`;
}

/**
 * The nodes Slurm keeps out of production, by node or by reason: the site's setting, which follows
 * the size of the cluster, until the user's switch says otherwise.
 */
export function OutOfProduction({
  picked,
  onPick,
}: {
  /** The nodes of the form. */
  picked: ReadonlySet<string>;
  /** Puts these nodes in the form. None for whoever cannot act. */
  onPick?: (hosts: string[]) => void;
}) {
  const hosts = useSnapshot(selectHosts);
  const { waiting, stale, notRead } = useSnapshot(selectNodesState);
  const { slurm, maps, operations } = useConfig();
  const large = useSizeClass() === 'large';
  const bySize = large ? 'reason' : 'node';
  const [view, setView] = useKeptChoice<View>({
    key: OUT_CHOICE_KEY,
    site: `${slurm.outOfProduction}/${maps.marksMax}`,
    offered: VIEWS,
    start: slurm.outOfProduction === 'auto' ? bySize : slurm.outOfProduction,
  });
  const out = useMemo(() => hosts.filter(slurmOut), [hosts]);
  const resuming = useMemo(() => countSlurm(hosts).resuming, [hosts]);
  const reasons = useMemo(
    () => (view === 'reason' ? reasonRows(hosts, operations.stormRackPercent) : []),
    [view, hosts, operations.stormRackPercent]
  );
  const heading = useRef<HTMLHeadingElement>(null);
  // Old data cannot say that no node is out.
  const empty: Empty = {
    emptyTitle: stale
      ? STALE
      : resuming > 0
        ? `${resuming} resuming`
        : 'Every node is in production',
    emptyDescription: stale
      ? (notRead ?? 'No node can be called in production from old data.')
      : 'No node is drained or down in Slurm.',
  };
  return (
    <Panel
      title="Out of production"
      heading={heading}
      sub={
        view === 'reason' && waiting === null
          ? reasonsSub(out.length, onPick !== undefined)
          : 'Drained and down nodes, with the reason Slurm keeps and when it set it.'
      }
      action={
        waiting === null ? (
          <SegmentedControl
            aria-label="Out of production view"
            size="sm"
            options={OPTIONS}
            value={view}
            onChange={setView}
          />
        ) : undefined
      }
      wrap
      flush={waiting === null}
    >
      {waiting !== null ? (
        <NoDataYet waiting={waiting} />
      ) : view === 'reason' ? (
        <ByReason
          rows={reasons}
          stale={stale}
          picked={picked}
          onPick={onPick}
          heading={heading}
          {...empty}
        />
      ) : (
        <ByNode hosts={out} heading={heading} {...empty} />
      )}
    </Panel>
  );
}
