import { Button, DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router';
import { USER } from '../../app/role';
import { Panel } from '../../components/Panel';
import { SlurmBadge } from '../../components/SlurmBadge';
import { useRunAction } from '../../components/useRunAction';
import type { Host, Snapshot } from '../../data/model';
import { useActions, useSnapshot } from '../../data/source';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

/** The nodes Slurm keeps out of production, with its reason, how long ago, and a way back. */
export function OutOfProduction() {
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const act = useActions();
  const run = useRunAction();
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
  // focus moves to the Resume of the row that takes its place, or to the table if there is none.
  const region = useRef<HTMLDivElement>(null);
  const resumed = useRef<{ at: number; button: HTMLElement } | null>(null);
  useEffect(() => {
    const pending = resumed.current;
    if (pending === null || region.current === null) return;
    if (pending.button.isConnected) {
      // Its row is still there: wait for it to go, unless the focus has moved on.
      if (document.activeElement !== pending.button) resumed.current = null;
      return;
    }
    resumed.current = null;
    if (document.activeElement !== document.body) return;
    const next = rows[Math.min(pending.at, rows.length - 1)];
    const button = [...region.current.querySelectorAll('button')].find(
      (b) => b.getAttribute('aria-label') === `Resume ${next?.name}`
    );
    (button ?? region.current).focus();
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
      { key: 'state', label: 'State', render: (h) => <SlurmBadge state={h.slurm!} /> },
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
      {
        key: 'resume',
        label: <span className="sr-only">Resume</span>,
        align: 'end',
        render: (h) => (
          <Button
            size="sm"
            variant="secondary"
            icon={CirclePlay}
            aria-label={`Resume ${h.name}`}
            onClick={(e) => {
              if (run(`Resume ${h.name}`, () => act.resume([h.name], USER))) {
                resumed.current = { at: rows.indexOf(h), button: e.currentTarget };
              }
            }}
          >
            Resume
          </Button>
        ),
      },
    ],
    [now, act, run, rows]
  );
  return (
    <Panel
      title="Out of production"
      sub="Drained and down nodes, with the reason Slurm keeps and when it set it."
      flush
    >
      <div ref={region} tabIndex={-1} className="outline-none">
        <DataTable
          aria-label="Out of production"
          rows={rows}
          columns={columns}
          rowKey={(h) => h.name}
          emptyTitle="Every node is in production"
        />
      </div>
    </Panel>
  );
}
