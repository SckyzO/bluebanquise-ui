// The nodes of a small cluster, a row each: its state, its jobs or why it is out, and the action on
// it, in place of the partitions, the map and Out of production.
import { AlertBanner, Button, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { focusableHeading } from '../../app/focus';
import { useRole } from '../../app/role';
import { useHasTool } from '../../app/site';
import { menuLabel } from '../../components/actionAsks';
import { backToOpener } from '../../components/actions/backToOpener';
import { menuItems } from '../../components/actions/menuItems';
import {
  NodeActionDialogs,
  type NodeActionRequest,
} from '../../components/actions/NodeActionDialogs';
import { badgeLabel } from '../../components/badgeLabel';
import { slurmCellState } from '../../components/mapLayers';
import { NoDataYet } from '../../components/NoDataYet';
import { Panel } from '../../components/Panel';
import { SlurmStateBadge } from '../../components/SlurmStateBadge';
import { AppTable } from '../../components/table/AppTable';
import { Cut, Duration, Moment, NodeSet, Nothing } from '../../components/table/cells';
import { nameWidth, useWindow } from '../../components/table/widths';
import { formatDuration } from '../../data/age';
import { hostNow } from '../../data/hostNow';
import { jobsByHost, knownJobs } from '../../data/jobsOnHosts';
import type { Host, SlurmJob, Snapshot } from '../../data/model';
import { slurmOut } from '../../data/production';
import { useSnapshot, useSource } from '../../data/source';
import { selectNodesState, STALE } from './selectors';
import { RESUME, useResume } from './useResume';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;
const nameOf = (h: Host) => h.name;

// The jobs that a cell names: past them, it counts the rest.
const JOBS_NAMED = 2;

/** "wrf_run (bmartin), nemo_ocean (emoreau) and 1 more", and all of them. */
function jobsText(jobs: readonly SlurmJob[]): { text: string; all: string } {
  const each = jobs.map((job) => `${job.name} (${job.user})`);
  const more = each.length - JOBS_NAMED;
  const all = each.join(', ');
  const text = more > 0 ? `${each.slice(0, JOBS_NAMED).join(', ')} and ${more} more` : all;
  return { text, all };
}

type JobsOn = (host: Host) => readonly SlurmJob[] | null;

/** The jobs of a node, or why there are none to name: a node that drains still runs some. */
function JobsCell({ host, jobsOn }: { host: Host; jobsOn: JobsOn }) {
  const jobs = jobsOn(host);
  if (jobs === null || (jobs.length === 0 && host.draining)) return <Nothing word="unknown" />;
  if (jobs.length === 0) return <Nothing word="none" />;
  const { text, all } = jobsText(jobs);
  return <Cut text={text} title={all} />;
}

export function NodesTable() {
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const jobs = useSnapshot(knownJobs);
  const { waiting, stale, notRead } = useSnapshot(selectNodesState);
  const source = useSource();
  const { role, canAct } = useRole();
  const hasJobs = useHasTool('slurmrestd');
  const { roomy, widest } = useWindow();
  const [request, setRequest] = useState<NodeActionRequest | null>(null);
  const closeRequest = useCallback(() => setRequest(null), []);
  const heading = useRef<HTMLHeadingElement>(null);
  const rows = useMemo(
    () => hosts.filter((h) => h.slurm !== null).sort((a, b) => (a.name < b.name ? -1 : 1)),
    [hosts]
  );
  const resume = useResume(rows, heading);
  const jobsOn = useMemo<JobsOn>(() => {
    const byHost = jobs && jobsByHost(jobs.running);
    return (h) => byHost && (byHost.get(h.name) ?? []);
  }, [jobs]);

  const drain = useCallback(
    (host: Host, button: HTMLButtonElement) => {
      const { sources, silences } = source.getSnapshot();
      const items = menuItems([host], { role, can: source.can, sources, silences });
      const item = items.find(({ key }) => key === 'drain');
      if (item === undefined) return;
      setRequest({
        item,
        returnFocus: backToOpener({ current: button }, () => focusableHeading(heading.current)),
      });
    },
    [source, role]
  );
  const action = useCallback(
    (h: Host) => {
      const out = slurmOut(h);
      // One button, whose words change with the node: it keeps the focus.
      return (
        <Button
          size="xs"
          variant="secondary"
          icon={out ? CirclePlay : undefined}
          // No higher than the line it is on: its row is as high as one without it.
          className="-my-1"
          aria-label={`${out ? RESUME : `${menuLabel('drain')} `}${h.name}`}
          onClick={(e) => (out ? resume(h.name, e.currentTarget) : drain(h, e.currentTarget))}
        >
          {out ? 'Resume' : menuLabel('drain')}
        </Button>
      );
    },
    [resume, drain]
  );

  const nameColumn = useMemo(() => nameWidth(rows.map(nameOf), widest ? 7 : 6), [rows, widest]);
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'node',
        label: 'Node',
        width: nameColumn,
        render: (h) => <NodeSet hosts={[h.name]} />,
        sortable: true,
        sortValue: nameOf,
      },
      {
        key: 'state',
        label: 'State',
        width: widest ? '9rem' : '8.5rem',
        render: (h) => <SlurmStateBadge host={h} state={slurmCellState(h)} />,
        sortable: true,
        sortValue: (h) => badgeLabel('slurm', slurmCellState(h)),
      },
      // Partitions and Since leave a narrow window: the action, last, stays in the card.
      ...(!roomy
        ? []
        : [
            {
              key: 'partitions',
              label: 'Partitions',
              width: widest ? '9rem' : '7.5rem',
              render: (h: Host) =>
                h.partitions.length === 0 ? (
                  <Nothing word="none" />
                ) : (
                  <Cut text={h.partitions.join(', ')} />
                ),
            },
          ]),
      ...(!hasJobs
        ? []
        : [
            {
              key: 'jobs',
              label: 'Jobs',
              render: (h: Host) => <JobsCell host={h} jobsOn={jobsOn} />,
            },
          ]),
      {
        key: 'reason',
        label: 'Reason',
        render: (h) =>
          h.slurmReason === '' ? <Nothing word="none" /> : <Cut text={h.slurmReason} />,
      },
      // For says the same.
      ...(!roomy
        ? []
        : [
            {
              key: 'since',
              label: 'Since',
              width: widest ? '9.25rem' : '7.75rem',
              align: 'end' as const,
              render: (h: Host) =>
                slurmOut(h) ? <Moment at={h.slurmReasonAt} now={now} /> : <Nothing word="none" />,
            },
          ]),
      {
        key: 'for',
        label: 'For',
        width: widest ? '6rem' : '5.5rem',
        align: 'end',
        render: (h) =>
          slurmOut(h) ? (
            <Duration ms={h.slurmReasonAt === null ? null : now - h.slurmReasonAt} />
          ) : (
            <Nothing word="none" />
          ),
      },
      ...(!canAct
        ? []
        : [
            {
              key: 'action',
              label: <span className="sr-only">Action</span>,
              width: widest ? '7.5rem' : '7rem',
              align: 'end' as const,
              render: action,
            },
          ]),
    ],
    [now, hasJobs, jobsOn, canAct, action, nameColumn, roomy, widest]
  );
  const phone = useCallback(
    (h: Host) => {
      const on = hasJobs ? jobsOn(h) : null;
      const why = [
        h.slurmReasonAt === null ? '' : formatDuration(now - h.slurmReasonAt),
        h.slurmReason === '' ? '' : hostNow(h, null),
      ]
        .filter((fact) => fact !== '')
        .join(' · ');
      return {
        first: (
          <>
            <span className="flex items-center gap-2">
              <NodeSet hosts={[h.name]} />
              <SlurmStateBadge host={h} state={slurmCellState(h)} />
            </span>
            {canAct && action(h)}
          </>
        ),
        second: slurmOut(h)
          ? why || <Nothing word="unknown" />
          : on === null
            ? null
            : on.length > 0
              ? jobsText(on).text
              : 'No job',
      };
    },
    [now, hasJobs, jobsOn, canAct, action]
  );

  return (
    <Panel
      title="Nodes"
      heading={heading}
      sub={
        hasJobs
          ? 'Every node: its jobs, or why it is out'
          : 'Every node, and the reason of those that are out'
      }
      flush={waiting === null}
    >
      {waiting !== null ? (
        <NoDataYet waiting={waiting} />
      ) : (
        <>
          {stale && (
            <div className="px-4 pt-4">
              <AlertBanner intent="warning">
                {STALE}.{' '}
                <span className="font-normal">
                  {notRead ?? 'No node can be called in production from old data.'}
                </span>
              </AlertBanner>
            </div>
          )}
          <AppTable
            place="card"
            stickyHeader="page"
            aria-label="Slurm nodes"
            rows={rows}
            columns={columns}
            phone={phone}
            rowKey={nameOf}
            pagination={false}
            emptyTitle="No node"
            emptyDescription="Slurm names no host of the inventory."
          />
        </>
      )}
      <NodeActionDialogs request={request} context={null} prefill="" onClose={closeRequest} />
    </Panel>
  );
}
