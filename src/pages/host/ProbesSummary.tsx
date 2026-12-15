import { Badge, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { ClipboardCheck } from 'lucide-react';
import { useState } from 'react';
import { Panel } from '../../components/Panel';
import type { HostDetail, ProbeResult } from '../../data/model';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

function Row({
  probe,
  lastProbe,
  now,
}: {
  probe: ProbeResult;
  lastProbe: number | null;
  now: number;
}) {
  const status =
    probe.ok === false ? (
      <Badge intent="danger">Critical</Badge>
    ) : probe.ok === true ? (
      <Badge intent="success">OK</Badge>
    ) : (
      <Badge>Unknown</Badge>
    );
  return (
    <li className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 text-sm">
      {status}
      <span>
        {probe.label} <span className="font-mono text-(--color-text-secondary)">{probe.id}</span>
      </span>
      <span className="min-w-0 flex-1 break-words text-(--color-text-secondary)">
        {probe.ok === false
          ? probe.output.split('\n')[0]
          : probe.ok === null
            ? 'not run yet'
            : 'passed'}
      </span>
      {lastProbe !== null && (
        <span className="text-(--color-text-secondary)">
          <RelativeTime value={lastProbe} now={now} />
        </span>
      )}
    </li>
  );
}

/** The Overview's Probes card: what fails, what never ran, and the passed ones on one line. */
export function ProbesSummary({
  supervision,
  now,
  onTab,
}: {
  supervision: HostDetail['supervision'];
  now: number;
  onTab: (tab: HostTab) => void;
}) {
  const { lastProbe, probes } = supervision;
  const [open, setOpen] = useState(false);
  const failed = probes.filter((p) => p.ok === false);
  const unknown = probes.filter((p) => p.ok === null);
  const passed = probes.filter((p) => p.ok === true);
  const action = (
    <div className="flex items-center gap-2">
      {failed.length > 0 ? (
        <Badge intent="danger">{failed.length} failed</Badge>
      ) : lastProbe !== null ? (
        <Badge intent="success">All passed</Badge>
      ) : undefined}
      <TabLink tab="probes" onTab={onTab} className="text-sm">
        All {probes.length}
      </TabLink>
    </div>
  );
  if (lastProbe === null) {
    return (
      <Panel title="Probes" action={action}>
        <EmptyState
          compact
          icon={ClipboardCheck}
          title="Never probed"
          description="The loop has not reached this host yet. Probe now runs its checks."
        />
      </Panel>
    );
  }
  return (
    <Panel
      title="Probes"
      sub={
        <>
          Last pass <RelativeTime value={lastProbe} now={now} />
        </>
      }
      action={action}
    >
      <ul className="divide-y divide-(--color-border)">
        {[...failed, ...unknown].map((p) => (
          <Row key={p.id} probe={p} lastProbe={lastProbe} now={now} />
        ))}
        {passed.length > 0 && (
          <li className="py-2 text-sm">
            <button
              type="button"
              aria-expanded={open}
              onClick={() => setOpen(!open)}
              className="text-start text-(--color-text-secondary) hover:underline"
            >
              {passed.length} passed: {passed.map((p) => p.label).join(', ')}
            </button>
          </li>
        )}
        {open && passed.map((p) => <Row key={p.id} probe={p} lastProbe={lastProbe} now={now} />)}
      </ul>
    </Panel>
  );
}
