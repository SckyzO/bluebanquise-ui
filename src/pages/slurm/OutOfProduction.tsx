import { Button, DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { focusHeading } from '../../app/focus';
import { useRole } from '../../app/role';
import { DIRECT_ASKS, requestOf } from '../../components/actionAsks';
import { slurmCellState } from '../../components/mapLayers';
import { Panel } from '../../components/Panel';
import { NodeStateBadge } from '../../components/NodeStateBadge';
import { NoDataYet } from '../../components/NoDataYet';
import { useRunAction } from '../../components/useRunAction';
import type { Host, Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { selectNodesState } from './selectors';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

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
  // A Resume takes its node out of the table, and the button it was pressed with goes with it: the
  // focus moves to the Resume of the row that takes its place, or to the heading of the panel if there is none.
  const panel = useRef<HTMLDivElement>(null);
  const resumed = useRef<{ at: number; button: HTMLElement } | null>(null);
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
    const next = rows[Math.min(pending.at, rows.length - 1)];
    const button = [...panel.current.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === `Resume ${next?.name}`
    );
    if (button) button.focus();
    else focusHeading(panel.current.querySelector('h2'));
  }, [rows]);
  const columns = useMemo<ColumnDef<Host>[]>(
    () => [
      {
        key: 'node',
        label: 'Node',
        render: (h) => (
          <Link to={`/hosts/${h.name}`} className="font-mono underline-offset-2 hover:underline">
            {h.name}
          </Link>
        ),
      },
      {
        key: 'state',
        label: 'State',
        render: (h) => <NodeStateBadge layer="slurm" state={slurmCellState(h)} />,
      },
      {
        key: 'reason',
        label: 'Reason',
        render: (h) => (h.slurmReason === '' ? '—' : h.slurmReason),
      },
      {
        key: 'since',
        label: 'Since',
        render: (h) => {
          return h.slurmReasonAt === null ? (
            '—'
          ) : (
            <RelativeTime value={h.slurmReasonAt} now={now} />
          );
        },
      },
      ...(!canAct
        ? []
        : [
            {
              key: 'resume',
              label: <span className="sr-only">Resume</span>,
              align: 'end' as const,
              render: (h: Host) => (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={CirclePlay}
                  aria-label={`Resume ${h.name}`}
                  onClick={(e) => {
                    if (run(`Resume ${h.name}`, requestOf(DIRECT_ASKS.resume, [h.name], user))) {
                      resumed.current = { at: rows.indexOf(h), button: e.currentTarget };
                    }
                  }}
                >
                  Resume
                </Button>
              ),
            },
          ]),
    ],
    [now, run, rows, user, canAct]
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
          <DataTable
            aria-label="Out of production"
            rows={rows}
            columns={columns}
            rowKey={(h) => h.name}
            // Old data cannot say that no node is out.
            emptyTitle={stale ? 'Slurm data is stale' : 'Every node is in production'}
            emptyDescription={
              stale
                ? (notRead ?? 'No node can be called in production from old data.')
                : 'No node is drained or down in Slurm.'
            }
            pagination="auto"
            card={false}
          />
        )}
      </Panel>
    </div>
  );
}
