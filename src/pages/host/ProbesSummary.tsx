import { Badge, EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { ClipboardCheck } from 'lucide-react';
import { useState } from 'react';
import type { HostDetail, ProbeResult } from '../../data/model';
import { CardMeta, OverviewCard } from './OverviewCard';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

/**
 * One check, on one line from a card width of 32rem: its status, its label and id, what it said and
 * the time of the pass, each in a column of the list. Narrower, what it said goes under them. What
 * it said is cut at the card's edge, whole in the DOM and in its `title`.
 */
function Row({ probe, lastProbe, now }: { probe: ProbeResult; lastProbe: number; now: number }) {
  const status =
    probe.ok === false ? (
      <Badge intent="danger">Critical</Badge>
    ) : probe.ok === true ? (
      <Badge intent="success">OK</Badge>
    ) : (
      <Badge>Unknown</Badge>
    );
  const said =
    probe.ok === false ? probe.output.split('\n')[0] : probe.ok === null ? 'not run yet' : 'passed';
  return (
    <li className="py-row-6 col-span-full grid grid-cols-subgrid items-baseline gap-y-0.5 text-sm">
      <span>{status}</span>
      <span>
        {probe.label} <span className="font-mono text-(--color-text-secondary)">{probe.id}</span>
      </span>
      <span
        title={probe.ok === false ? said : undefined}
        className="col-span-full row-start-2 truncate text-(--color-text-secondary) @lg:col-span-1 @lg:row-start-auto"
      >
        {said}
      </span>
      <span className="col-start-3 row-start-1 text-end text-xs text-(--color-text-secondary) @lg:col-start-auto @lg:row-start-auto">
        <RelativeTime value={lastProbe} now={now} />
      </span>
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
    <TabLink tab="probes" onTab={onTab}>
      All {probes.length}
    </TabLink>
  );
  if (lastProbe === null) {
    return (
      <OverviewCard title="Probes" action={action}>
        <EmptyState
          compact
          icon={ClipboardCheck}
          title="Never probed"
          description="The loop has not reached this host yet. Probe now runs its checks."
        />
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Probes"
      meta={
        <>
          {failed.length > 0 ? (
            <Badge intent="danger">{failed.length} failed</Badge>
          ) : (
            <Badge intent="success">All passed</Badge>
          )}
          {/* Each row ends with the time of the pass; with no row, the header says it. */}
          {failed.length + unknown.length === 0 && (
            <CardMeta>
              Last pass <RelativeTime value={lastProbe} now={now} />
            </CardMeta>
          )}
        </>
      }
      action={action}
    >
      <div className="@container">
        <ul className="grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-2.5 divide-y divide-(--color-border) @lg:grid-cols-[auto_auto_minmax(0,1fr)_auto]">
          {[...failed, ...unknown].map((p) => (
            <Row key={p.id} probe={p} lastProbe={lastProbe} now={now} />
          ))}
          {passed.length > 0 && (
            <li className="py-row-6 col-span-full text-sm">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpen(!open)}
                className="text-brand-600 dark:text-brand-400 text-start hover:underline"
              >
                {passed.length} passed: {passed.map((p) => p.label).join(', ')}
                <span aria-hidden="true" className="ms-1">
                  {open ? '▾' : '▸'}
                </span>
              </button>
            </li>
          )}
          {open && passed.map((p) => <Row key={p.id} probe={p} lastProbe={lastProbe} now={now} />)}
        </ul>
      </div>
    </OverviewCard>
  );
}
