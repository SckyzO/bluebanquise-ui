import { Button, DataTable, RelativeTime, type ColumnDef } from '@sckyzo/cosmos-react';
import { CirclePlay } from 'lucide-react';
import { useMemo } from 'react';
import { Link } from 'react-router';
import { USER } from '../../app/role';
import { Panel } from '../../components/Panel';
import { SlurmBadge } from '../../components/SlurmBadge';
import { useRunAction } from '../../components/useRunAction';
import type { Host, Snapshot } from '../../data/model';
import { useActions, useSnapshot } from '../../data/source';
import { drainedSince } from './stats';

const selectHosts = (s: Snapshot) => s.hosts;
const selectActions = (s: Snapshot) => s.actions;
const selectNow = (s: Snapshot) => s.now;

/** The nodes Slurm keeps out of production, with its reason, how long ago, and a way back. */
export function OutOfProduction() {
  const hosts = useSnapshot(selectHosts);
  const actions = useSnapshot(selectActions);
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
  const since = useMemo(() => drainedSince(actions), [actions]);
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
          const at = since.get(h.name);
          return at === undefined ? '—' : <RelativeTime value={at} now={now} />;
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
            onClick={() => run(`Resume ${h.name}`, () => act.resume([h.name], USER))}
          >
            Resume
          </Button>
        ),
      },
    ],
    [since, now, act, run]
  );
  return (
    <Panel
      title="Out of production"
      sub="Drained and down nodes, with the reason Slurm keeps. The age is known for nodes drained through this pack."
      flush
    >
      <DataTable
        aria-label="Out of production"
        rows={rows}
        columns={columns}
        rowKey={(h) => h.name}
        emptyTitle="Every node is in production"
      />
    </Panel>
  );
}
