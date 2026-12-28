import {
  Badge,
  ErrorState,
  Link,
  Tooltip,
  type ColumnDef,
  type DataTableSort,
} from '@sckyzo/cosmos-react';
import { ArrowRight, Info } from 'lucide-react';
import { createContext, useContext, useMemo, useRef } from 'react';
import { KIND_LABELS, KIND_SWATCHES } from '../../components/groupKinds';
import { AppTable } from '../../components/table/AppTable';
import { ToggleChip } from '../../components/ToggleChip';
import type { GroupKind, Host, ProbeGroup } from '../../data/model';
import { notCheckedIn } from '../../data/probeTargets';
import { drainsNode, runsOverSsh } from '../../data/rules';

const KINDS = Object.keys(KIND_LABELS) as GroupKind[];

/** The square of a kind, in the box its chip gives an icon. */
const kindIcon = (kind: GroupKind) =>
  function KindIcon({ className }: { className?: string }) {
    return (
      <span aria-hidden className={`grid place-items-center ${className}`}>
        <span className={`size-2 rounded-xs ${KIND_SWATCHES[kind]}`} />
      </span>
    );
  };

const KIND_ICONS: Record<GroupKind, ReturnType<typeof kindIcon>> = {
  function: kindIcon('function'),
  hardware: kindIcon('hardware'),
  os: kindIcon('os'),
  custom: kindIcon('custom'),
};

/** The Hosts tab on the hosts of the group, and nothing else of the current URL. */
const hostsHref = (g: ProbeGroup) => `/hosts?${new URLSearchParams({ group: g.name })}`;

const NOT_SET = <Muted>Not set</Muted>;

function Muted({ children }: { children: string }) {
  return <span className="text-(--color-text-secondary)">{children}</span>;
}

// The link of the row covers its cells: what has a tooltip goes above it.
const ABOVE_ROW_LINK = 'focus-visible:focus-indicator relative z-1 cursor-help';

const PROBE_CHIP =
  'max-w-full rounded-md border bg-gray-50 text-start px-2 py-0.5 font-mono text-xs wrap-anywhere dark:bg-black/20';

// Not in the columns: they would change with each pass, and the table would draw every row again.
const NotChecked = createContext<ReturnType<typeof notCheckedIn>>(new Map());

/**
 * A probe of a group and its arguments; a dashed one runs on the management host. It says how many
 * hosts could not check it at their last pass.
 */
function Probe({ id, args, group }: ProbeGroup['probes'][number] & { group: ProbeGroup }) {
  const notChecked = useContext(NotChecked).get(group)?.get(id) ?? 0;
  // The count wraps under the text, and starts where it starts.
  const chip = `${PROBE_CHIP} ${notChecked > 0 ? 'inline-flex flex-wrap items-center gap-x-1.5' : 'inline-block'}`;
  const count = notChecked > 0 && (
    <>
      <span className="sr-only">, </span>
      <Badge intent="warning" className="font-sans">
        Not checked on {notChecked} {notChecked === 1 ? 'host' : 'hosts'}
      </Badge>
    </>
  );
  const probe = (
    <>
      {id}
      {args !== '' && (
        <>
          {' '}
          <span className="text-amber-700 dark:text-amber-400">{args}</span>
        </>
      )}
    </>
  );
  const text = notChecked > 0 ? <span>{probe}</span> : probe;
  if (runsOverSsh(id)) {
    return (
      <span className={`${chip} border-(--color-border)`}>
        {text}
        {count}
      </span>
    );
  }
  // The chip says it to a screen reader. The tooltip describes the span around it, which takes no
  // focus, so that it is not read as well.
  return (
    <Tooltip content="Runs on the management host">
      <span className="flex">
        <span
          tabIndex={0}
          className={`${chip} ${ABOVE_ROW_LINK} border-dashed border-gray-400 dark:border-gray-500`}
        >
          {text}
          <span className="sr-only">, runs on the management host</span>
          {count}
        </span>
      </span>
    </Tooltip>
  );
}

/** Whether the group sets an on-fail command, in full in a tooltip, on hover and keyboard focus. */
function OnFail({ command }: { command: string }) {
  return (
    // A block of the word's own width, which keeps it on the line of the other cells.
    <div className="w-fit">
      <Tooltip
        block
        position="bottom"
        maxWidth="max-w-[min(40rem,90vw)]"
        content={<span className="font-mono wrap-anywhere">{command}</span>}
      >
        <span
          tabIndex={0}
          className={`${ABOVE_ROW_LINK} rounded-sm underline decoration-dotted underline-offset-3`}
        >
          {drainsNode(command) ? 'Yes, drain' : 'Yes'}
        </span>
      </Tooltip>
    </div>
  );
}

const COLUMNS: ColumnDef<ProbeGroup>[] = [
  {
    key: 'name',
    label: 'Group',
    width: '12.75rem',
    render: (g) => <span className="font-mono font-medium wrap-anywhere">{g.name}</span>,
    sortable: true,
    sortValue: (g) => g.name,
    searchValue: (g) => g.name,
  },
  {
    key: 'kind',
    label: 'Kind',
    width: '7.75rem',
    render: (g) => (
      <span className="flex items-center gap-1.5">
        <span aria-hidden className={`size-2 rounded-xs ${KIND_SWATCHES[g.kind]}`} />
        {KIND_LABELS[g.kind]}
      </span>
    ),
    sortable: true,
    sortValue: (g) => KINDS.indexOf(g.kind),
  },
  {
    key: 'hosts',
    label: 'Hosts',
    width: '8.25rem',
    render: (g) => (
      <Link href={hostsHref(g)} className="whitespace-nowrap">
        {g.hosts.length} {g.hosts.length === 1 ? 'host' : 'hosts'}
        <ArrowRight aria-hidden className="size-3.5" />
      </Link>
    ),
    sortable: true,
    sortValue: (g) => g.hosts.length,
  },
  {
    key: 'probes',
    label: 'Probes and arguments',
    // On a card the label sits beside the chips, which need the width.
    mobileLabel: 'Probes',
    minWidth: '20rem',
    render: (g) =>
      g.probes.length === 0 ? (
        <Muted>None of its own</Muted>
      ) : (
        <ul className="flex flex-wrap gap-1.5 max-sm:justify-end">
          {g.probes.map((p) => (
            <li key={p.id} className="flex max-w-full">
              <Probe {...p} group={g} />
            </li>
          ))}
        </ul>
      ),
    // A line each, so that no search matches across two names.
    searchValue: (g) => g.probes.map((p) => p.id).join('\n'),
  },
  {
    key: 'drift',
    label: 'Drift check',
    width: '8.75rem',
    render: (g) => (g.driftCheck === null ? NOT_SET : g.driftCheck ? 'On' : 'Off'),
  },
  {
    key: 'onFail',
    label: 'On fail',
    width: '7rem',
    render: (g) => (g.onFail === null ? <Muted>No</Muted> : <OnFail command={g.onFail} />),
  },
  {
    key: 'sshUser',
    label: 'SSH user',
    width: '7rem',
    render: (g) =>
      g.sshUser === null ? NOT_SET : <span className="font-mono wrap-anywhere">{g.sshUser}</span>,
  },
];

/** What the reader picked on the tab. */
export type GroupsView = { kind: GroupKind | null; search: string; sort: DataTableSort };

/**
 * What each inventory group sets by itself, before any merge. The rows start in the order written,
 * which is the merge order. The kind, the search and the sort are the page's to keep while another
 * tab shows, and stay out of the URL: `q` is the Hosts tab's.
 */
export function GroupsTab({
  groups,
  hosts,
  error,
  onRetry,
  view,
  onViewChange,
}: {
  /** Null while they are not known. */
  groups: ProbeGroup[] | null;
  /** Every host, for the probes that some could not check. */
  hosts: readonly Host[];
  error: string | null;
  onRetry: () => void;
  view: GroupsView;
  onViewChange: (change: Partial<GroupsView>) => void;
}) {
  const { kind: picked, search, sort } = view;
  const setPicked = (kind: GroupKind | null) => onViewChange({ kind });
  const list = useRef<HTMLDivElement>(null);
  // Retry goes with the press: the list, which stays through every answer, takes the focus.
  const retry = () => {
    onRetry();
    list.current?.focus({ preventScroll: true });
  };
  const shown = useMemo(
    () => (groups ?? []).filter((g) => picked === null || g.kind === picked),
    [groups, picked]
  );
  const notChecked = useMemo(() => notCheckedIn(hosts, groups ?? []), [hosts, groups]);
  const counted = (label: string, kind: GroupKind | null) =>
    groups === null
      ? label
      : `${label} (${groups.filter((g) => kind === null || g.kind === kind).length})`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div role="group" aria-label="Kind" className="flex flex-wrap gap-2">
          <ToggleChip
            label={counted('All', null)}
            pressed={picked === null}
            onToggle={() => setPicked(null)}
          />
          {KINDS.map((kind) => (
            <ToggleChip
              key={kind}
              label={counted(KIND_LABELS[kind], kind)}
              icon={KIND_ICONS[kind]}
              pressed={picked === kind}
              onToggle={() => setPicked(picked === kind ? null : kind)}
            />
          ))}
        </div>
        <p className="text-sm text-(--color-text-secondary)">
          Set in the inventory:{' '}
          <span className="font-mono text-xs wrap-anywhere">
            {'bluebanquise_supervision_checks.<group>'}
          </span>
        </p>
      </div>
      <div className="flex gap-2.5 rounded-lg border border-(--color-border) bg-(--color-bg-panel) px-3.5 py-3 text-sm">
        <Info aria-hidden className="text-brand-600 dark:text-brand-400 mt-0.5 size-4 shrink-0" />
        <p>
          Each group's own block. A host takes every group it is in, in the order written; for one
          probe name the later group wins, and ssh.username and drift_check come from the last group
          that sets them. A dashed probe runs on the management host, the others on the host behind
          the SSH gate.
        </p>
      </div>
      <div
        ref={list}
        tabIndex={-1}
        role="group"
        aria-label="Group list"
        className="focus-visible:focus-indicator rounded-xl"
      >
        {error !== null ? (
          // Not the table's own error state: it centers it on the table's width, which can pass the window's.
          <ErrorState title="Could not read the groups" description={error} onRetry={retry} />
        ) : (
          <NotChecked value={notChecked}>
            <AppTable
              place="page"
              aria-label="Groups"
              data-shortcut-filter=""
              rows={shown}
              columns={COLUMNS}
              rowKey={(g) => g.name}
              rowHref={hostsHref}
              searchValue={search}
              onSearchChange={(next) => onViewChange({ search: next })}
              sort={sort}
              onSortChange={(next) => onViewChange({ sort: next })}
              // No column filters: only the table's "Clear filters" calls this, and it empties the search.
              onFiltersChange={() => setPicked(null)}
              labels={{ searchPlaceholder: 'Search groups and probes…' }}
              pagination={false}
              loading={groups === null}
              emptyTitle={
                groups?.length === 0 ? 'No group sets a probe' : 'No group matches these filters'
              }
              emptyDescription={
                groups?.length === 0 ? undefined : 'Clear the search or the kind chip to see more.'
              }
            />
          </NotChecked>
        )}
      </div>
    </div>
  );
}
