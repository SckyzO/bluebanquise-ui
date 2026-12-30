// The nodes out of production, a row per reason. A row opens on its nodes, and Pick puts them in the
// form of the page.
import { Button, type ColumnDef } from '@sckyzo/cosmos-react';
import { memo, useCallback, useEffect, useMemo, useRef, type RefObject } from 'react';
import { focusHeading } from '../../app/focus';
import { badgeLabel } from '../../components/badgeLabel';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { CountedSet, Cut, Duration, NodeSet, Nothing } from '../../components/table/cells';
import { isLongSet } from '../../components/table/pageOf';
import { useWindow } from '../../components/table/widths';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
import type { Snapshot } from '../../data/model';
import { expand, fold } from '../../data/nodeset';
import { rackOf, rackWords } from '../../data/rackWords';
import { useSnapshot } from '../../data/source';
import { isPicked } from './nodeForm';
import type { ReasonRow } from './reasons';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;
const keyOf = (r: ReasonRow) => r.key;

// The longest set that Where says whole, in mono characters.
const WHERE_MAX = 16;
// Past that, the racks beside it are counted.
const RACKS_MAX = 3;

/** "Not responding, the whole rack r202"; empty when Slurm has no reason. */
function reasonText({ reason, rack }: ReasonRow): string {
  if (rack === null) return reason;
  return reason === '' ? `The whole rack ${rack}` : `${reason}, the whole rack ${rack}`;
}

/** "c[0033-0064] (32, r202)", or "58 nodes in 53 racks" for a long set. */
function Where({ row: { hosts, racks } }: { row: ReasonRow }) {
  const where = racks.length > RACKS_MAX ? [`${countText(racks.length)} racks`] : racks;
  if (isLongSet(hosts, fold(hosts), WHERE_MAX)) return <CountedSet hosts={hosts} />;
  return (
    <span className="flex min-w-0 gap-x-1.5">
      <NodeSet hosts={hosts} />
      {hosts.length > 1 && (
        <>
          {' '}
          <Cut text={`(${[countText(hosts.length), ...where].join(', ')})`} className="min-w-0" />
        </>
      )}
    </span>
  );
}

/** Each node of a set, a link. By its folded text: a tick that changes no node draws nothing. */
const NodeLinks = memo(function NodeLinks({ set, name }: { set: string; name: string }) {
  return (
    <ul
      aria-label={`Nodes: ${name}`}
      className="flex max-h-64 flex-wrap gap-x-3 gap-y-1 overflow-y-auto p-1 text-sm"
    >
      {expand(set).map((host) => (
        <li key={host}>
          <NodeSet hosts={[host]} />
        </li>
      ))}
    </ul>
  );
});

const openRow = (r: ReasonRow) => <NodeLinks set={fold(r.hosts)} name={r.key} />;

export function ByReason({
  rows,
  stale,
  picked,
  onPick,
  heading,
  emptyTitle,
  emptyDescription,
}: {
  rows: ReasonRow[];
  /** The data is too old to say a state from. */
  stale: boolean;
  /** The nodes of the form. */
  picked: ReadonlySet<string>;
  /** Puts these nodes in the form, or empties it of them. None for whoever cannot act. */
  onPick?: (hosts: string[]) => void;
  /** Takes the focus when the row that has it goes. */
  heading: RefObject<HTMLHeadingElement | null>;
  emptyTitle: string;
  emptyDescription: string;
}) {
  const now = useSnapshot(selectNow);
  const hosts = useSnapshot(selectHosts);
  const { roomy, widest } = useWindow();

  // The nodes of a row can all come back while it has the focus, which would fall to the page.
  const focused = useRef<Element | null>(null);
  useEffect(() => {
    if (focused.current === null || focused.current.isConnected) return;
    focused.current = null;
    if (document.activeElement === document.body) focusHeading(heading.current);
  });

  const pick = useCallback(
    (r: ReasonRow) => {
      if (onPick === undefined) return null;
      const pressed = isPicked(picked, r.hosts);
      const label = pressed ? 'Picked' : 'Pick';
      return (
        <Button
          size="xs"
          variant="secondary"
          // No higher than the line it is on: its row is as high as one without it.
          className="-my-1"
          aria-pressed={pressed}
          aria-label={`${label} ${r.key}`}
          onClick={() => onPick(r.hosts)}
        >
          {label}
        </Button>
      );
    },
    [onPick, picked]
  );
  const columns = useMemo<ColumnDef<ReasonRow>[]>(() => {
    const stateOf = (r: ReasonRow) => (stale ? 'unknown' : r.state);
    // Ascending, the shortest first.
    const since = (key: 'newest' | 'oldest', label: string): ColumnDef<ReasonRow> => ({
      key,
      label,
      width: '6.75rem',
      align: 'end',
      render: (r) => <Duration ms={r[key] === null ? null : now - r[key]} />,
      sortable: true,
      sortValue: (r) => (r[key] === null ? null : -r[key]),
    });
    return [
      {
        key: 'state',
        label: 'State',
        width: '7.5rem',
        render: (r) => <NodeStateBadge layer="slurm" state={stateOf(r)} />,
        sortable: true,
        sortValue: (r) => badgeLabel('slurm', stateOf(r)),
      },
      {
        key: 'nodes',
        label: 'Nodes',
        width: '6rem',
        align: 'end',
        render: (r) => <b className="font-semibold">{countText(r.hosts.length)}</b>,
        sortable: true,
        sortValue: (r) => r.hosts.length,
      },
      {
        key: 'reason',
        label: 'Reason',
        minWidth: '9rem',
        render: (r) => {
          const text = reasonText(r);
          return text === '' ? (
            <Nothing word="none" />
          ) : (
            <Cut text={text} className="font-medium" />
          );
        },
        sortable: true,
        sortValue: (r) => reasonText(r) || null,
      },
      {
        key: 'where',
        label: 'Where',
        width: widest ? '17rem' : roomy ? '14.5rem' : '12rem',
        render: (r) => <Where row={r} />,
      },
      {
        key: 'by',
        label: 'By',
        width: widest ? '9rem' : roomy ? '7.5rem' : '6.75rem',
        render: (r) => <Cut text={r.by.join(', ')} />,
      },
      since('newest', 'Newest'),
      ...(roomy ? [since('oldest', 'Oldest')] : []),
      ...(onPick === undefined
        ? []
        : [
            {
              key: 'pick',
              label: <span className="sr-only">Pick</span>,
              width: '5.5rem',
              align: 'end' as const,
              render: pick,
            },
          ]),
    ];
  }, [now, stale, roomy, widest, onPick, pick]);
  const phone = useCallback(
    (r: ReasonRow) => ({
      first: (
        <>
          <Cut text={reasonText(r) || 'No reason'} className="font-medium" />
          {pick(r)}
        </>
      ),
      second: [
        badgeLabel('slurm', stale ? 'unknown' : r.state),
        [
          `${countText(r.hosts.length)} ${r.hosts.length === 1 ? 'node' : 'nodes'}`,
          rackWords(r.hosts, rackOf(hosts)),
        ]
          .filter((part) => part !== null)
          .join(' '),
        r.newest === null ? null : formatDuration(now - r.newest),
      ]
        .filter((fact) => fact !== null)
        .join(' · '),
    }),
    [now, stale, hosts, pick]
  );
  return (
    <div
      onFocus={(e) => {
        focused.current = e.target;
      }}
      onBlur={(e) => {
        // Another window took the focus: this one gives it back to the same element.
        if (document.activeElement !== e.target) focused.current = null;
      }}
    >
      <AppTable
        place="card"
        aria-label="Out of production by reason"
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={keyOf}
        renderExpandedRow={openRow}
        emptyTitle={emptyTitle}
        emptyDescription={emptyDescription}
      />
    </div>
  );
}
