import type { ColumnDef } from '@sckyzo/cosmos-react';
import { useCallback, useMemo } from 'react';
import { useRole } from '../../app/role';
import { cellState, shownSlurmState } from '../../components/mapLayers';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { NodeSet, Nothing, Person } from '../../components/table/cells';
import { nameWidth } from '../../components/table/widths';
import { formatDuration } from '../../data/age';
import { jobsOnHosts, knownJobs } from '../../data/jobsOnHosts';
import type { Board, Host, Snapshot, SlurmJob } from '../../data/model';
import { expand } from '../../data/nodeset';
import { waitingForStore } from '../../data/noData';
import { hasOperation, hasSlurm } from '../../data/packs';
import type { ProductionStep } from '../../data/production';
import { selectSnapshot, useSnapshot } from '../../data/source';
import { nextStep, stepsOfHosts } from './stages';
import type { Item } from './types';
import type { NowData } from './useOperations';

const MUTED = 'text-(--color-text-muted)';

/** A node's state in Slurm, or that Slurm does not have it. */
function SlurmState({ host, snapshot }: { host: Host; snapshot: Snapshot }) {
  const state = shownSlurmState(host, snapshot.reads.slurmSummary.asOf !== null);
  return state === 'none' ? (
    <span className={MUTED}>Not a Slurm node</span>
  ) : (
    <NodeStateBadge layer="slurm" state={state} />
  );
}

/** How many running jobs each of `hosts` runs: each job's node set read once. */
function jobsPerHost(running: readonly SlurmJob[], hosts: readonly string[]): Map<string, number> {
  const counts = new Map(hosts.map((name) => [name, 0]));
  // The jobs on one of them, whose node sets read.
  for (const job of jobsOnHosts(running, hosts).jobs) {
    for (const name of expand(job.nodes)) {
      const n = counts.get(name);
      if (n !== undefined) counts.set(name, n + 1);
    }
  }
  return counts;
}

/** A node's cause: the words of its cell, and the whole of it in the cell's title. */
interface Cause {
  text: string;
  title: string;
}

/**
 * A node's own signal in words, short enough for one line: in maintenance, its first step back not
 * done, named by its id, as the number of steps can change; a latched check with how long ago; the
 * signal's label, an alert's name or a Slurm state and reason. An alert's summary, which names the
 * node again, is in the title. A viewer reads the public label, and the step and the time, which
 * are no free text.
 */
function causeOf(
  host: Host,
  item: Item,
  steps: ReadonlyMap<string, ProductionStep[]> | null,
  now: number,
  canRead: boolean
): Cause | null {
  const said = (text: string, title = text): Cause => ({ text, title });
  const list = steps?.get(host.name);
  const next = list === undefined ? null : nextStep(list);
  if (next !== null) return said(`Step ${next.index + 1}: ${next.name}`);
  const signal = item.signals.get(host.name);
  if (signal === undefined) return null;
  if (signal.cause.startsWith('check:') && host.latched && !signal.atIsFallback) {
    return said(`${signal.publicLabel} latched ${formatDuration(now - signal.at)} ago`);
  }
  if (!canRead) return said(signal.publicLabel);
  const { label, summary } = signal;
  return said(label, summary ? `${label}: ${summary}` : label);
}

/**
 * The nodes, each with its cause, its Slurm state, its running jobs, its power and who holds it,
 * every node checked but `unchecked`. A Back row's nodes have no cause.
 * No column for a pack the site does not have, nor for the jobs before Slurm has given them.
 */
export function IssueNodes({
  item,
  hosts,
  board,
  details,
  unchecked,
  onUncheck,
}: {
  item: Item | null;
  hosts: string[];
  board: Board;
  details: NowData['details'];
  unchecked: ReadonlySet<string>;
  onUncheck(hosts: ReadonlySet<string>): void;
}) {
  const { canRead } = useRole();
  const snapshot = useSnapshot(selectSnapshot);
  const { now } = snapshot;
  const awaited = waitingForStore(snapshot.reads) !== null;
  // Per snapshot, not per check: the steps are Now's, read from its details; the jobs every
  // running job.
  const steps = useMemo(
    () => (item?.kind === 'maintenance' ? stepsOfHosts(item.hosts, snapshot, details) : null),
    [item, snapshot, details]
  );
  // Without the Slurm pack, nothing says which nodes are Slurm's: no count, as the facts have none.
  const running = hasSlurm(snapshot) ? (knownJobs(snapshot)?.running ?? null) : null;
  const jobs = useMemo(
    () => (running === null ? null : jobsPerHost(running, hosts)),
    [running, hosts]
  );
  // One line per node, each column as wide as what it shows: "Not a Slurm node", "BMC error".
  // Cause takes the rest, 12rem at least, which most causes fill whole; in the 45rem panel the table
  // then scrolls sideways to Who, and Node stays in view. A Back row's nodes have no signal: no Cause.
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'node',
        label: 'Node',
        width: nameWidth(hosts, 5),
        pin: 'start',
        render: (h) => <NodeSet hosts={[h.name]} />,
      },
      ...(item === null
        ? []
        : [
            {
              key: 'cause',
              label: 'Cause',
              minWidth: '12rem',
              render: (h: Host) => {
                const cause = causeOf(h, item, steps, now, canRead);
                if (cause === null) return <Nothing word="none" />;
                return (
                  <span className="block truncate" title={cause.title}>
                    {cause.text}
                  </span>
                );
              },
            },
          ]),
      ...(hasSlurm(snapshot)
        ? [
            {
              key: 'slurm',
              label: 'Slurm',
              width: '9rem',
              render: (h: Host) => <SlurmState host={h} snapshot={snapshot} />,
            },
          ]
        : []),
      ...(jobs !== null
        ? [
            {
              key: 'jobs',
              label: 'Jobs',
              width: '4rem',
              align: 'end' as const,
              render: (h: Host) => jobs.get(h.name) ?? 0,
            },
          ]
        : []),
      ...(hasOperation(snapshot)
        ? [
            {
              key: 'power',
              label: 'Power',
              width: '8rem',
              render: (h: Host) => (
                <NodeStateBadge layer="power" state={cellState(h, 'power', snapshot)} />
              ),
            },
          ]
        : []),
      {
        key: 'who',
        label: 'Who',
        width: '7.5rem',
        render: (h) => {
          const by = board.claimByHost.get(h.name)?.by;
          if (by !== undefined) return <Person user={by} />;
          return awaited ? <Nothing word="unknown" /> : <span className={MUTED}>nobody</span>;
        },
      },
    ],
    [hosts, canRead, awaited, item, steps, now, jobs, snapshot, board]
  );
  // The card of a node opens nothing: its name stays a link.
  const phone = useCallback(
    (h: Host) => {
      const cause = item === null ? null : causeOf(h, item, steps, now, canRead);
      const count = jobs === null ? null : (jobs.get(h.name) ?? 0);
      const by = board.claimByHost.get(h.name)?.by ?? (awaited ? null : 'nobody');
      const second = [
        cause?.text ?? null,
        count === null ? null : `${count} job${count === 1 ? '' : 's'}`,
        by === board.me.user ? 'you' : by,
      ].filter((fact) => fact !== null);
      return {
        first: (
          <>
            <NodeSet hosts={[h.name]} />
            {hasSlurm(snapshot) && <SlurmState host={h} snapshot={snapshot} />}
          </>
        ),
        second: second.length > 0 ? second.join(' · ') : null,
      };
    },
    [canRead, awaited, item, steps, now, jobs, snapshot, board]
  );
  // In inventory order, as the item lists them.
  const held = new Set(hosts);
  const rows = snapshot.hosts.filter((h) => held.has(h.name));
  const selection = new Set(hosts.filter((name) => !unchecked.has(name)));

  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">Nodes</h3>
      <AppTable
        place="card"
        aria-label="Nodes"
        rows={rows}
        columns={columns}
        phone={phone}
        rowKey={(h) => h.name}
        selectable
        selection={selection}
        onSelectionChange={(kept) => onUncheck(new Set(hosts.filter((name) => !kept.has(name))))}
        // An item is a rack or a storm group at most: every node is on one page.
        pagination={false}
      />
    </section>
  );
}
