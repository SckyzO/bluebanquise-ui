import { Badge, RelativeTime } from '@sckyzo/cosmos-react';
import { Check, CircleCheck } from 'lucide-react';
import { formatWhen, useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import { allPassed, checkShort } from '../../data/checks';
import type { Host, HostDetail, ProbeResult, ReadState } from '../../data/model';
import { heldError } from '../../data/refreshError';
import { lastCheckedText } from './lastChecked';
import { NeverProbed, NoHostData } from './NoHostData';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

/**
 * A check that did not pass. A failed one: `Critical`, its label and id, the time of the last run
 * at the end, and under them its whole output, as the probe wrote it. One that could not check has
 * the same, with `Not checked` and what its last check found. One that never ran: `Unknown` and the
 * label, with nothing to show.
 */
function Row({ probe, lastProbe, now }: { probe: ProbeResult; lastProbe: number; now: number }) {
  const timeZone = useTimeZone();
  const last = lastCheckedText(probe, (t) => formatWhen(t, now, timeZone));
  const failed = probe.ok === false;
  const ran = failed || probe.notChecked;
  return (
    <li className="py-row-6 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        {failed ? (
          <Badge intent="danger">Critical</Badge>
        ) : probe.notChecked ? (
          <Badge intent="warning">Not checked</Badge>
        ) : (
          <Badge>Unknown</Badge>
        )}
        <span className="min-w-0">
          {probe.label}{' '}
          <span className="font-mono text-(--color-text-secondary)">{checkShort(probe.id)}</span>
        </span>
        <span className="ms-auto text-xs text-(--color-text-secondary)">
          {ran ? (
            <>
              last run <RelativeTime value={lastProbe} now={now} />
            </>
          ) : (
            'not run yet'
          )}
        </span>
      </div>
      {ran && (
        <pre className="mt-1.5 overflow-x-auto rounded-lg border border-(--color-border) bg-(--color-bg-base) px-2.5 py-1.5 font-mono text-xs break-words whitespace-pre-wrap">
          {probe.output}
        </pre>
      )}
      {last !== null && <p className="mt-1.5 text-(--color-text-secondary)">{last}</p>}
    </li>
  );
}

/**
 * The Overview's Probes card: what fails, what was not checked, what never ran, and the passed ones
 * on one line.
 */
export function ProbesSummary({
  host,
  supervision,
  read,
  now,
  oneLineEach,
}: {
  host: Host;
  supervision: HostDetail['supervision'];
  /** The read that gives `supervision`. */
  read: ReadState;
  now: number;
  /** One check a line on a wide Overview, which has the height for it: two otherwise. */
  oneLineEach: boolean;
}) {
  if (supervision === null) {
    return (
      <OverviewCard
        title="Probes"
        icon={SECTION_ICONS.probes}
        action={<SectionLink section="probes">All</SectionLink>}
      >
        <NoHostData host={host} read={read} />
      </OverviewCard>
    );
  }
  const { lastProbe, probes } = supervision;
  const failed = probes.filter((p) => p.ok === false);
  const notChecked = probes.filter((p) => p.notChecked);
  const unknown = probes.filter((p) => p.ok === null && !p.notChecked);
  const passed = probes.filter((p) => p.ok === true);
  // With no configuration, nothing says how many checks a host never probed has.
  const all = probes.length === 0 ? 'All' : `All ${probes.length}`;
  const action = <SectionLink section="probes">{all}</SectionLink>;
  if (lastProbe === null) {
    return (
      <OverviewCard title="Probes" icon={SECTION_ICONS.probes} action={action}>
        <RefreshError error={heldError(read, 'Supervision')} className="mb-1" />
        <NeverProbed />
      </OverviewCard>
    );
  }
  const noFault = allPassed(probes);
  return (
    <OverviewCard
      title="Probes"
      icon={SECTION_ICONS.probes}
      meta={
        <>
          {failed.length > 0 ? (
            <Badge intent="danger">
              {failed.length} of {probes.length} failed
            </Badge>
          ) : (
            <Badge intent={noFault ? 'success' : 'neutral'}>
              {passed.length} of {probes.length} passed
            </Badge>
          )}
          {/* Each failed row says its last run; with none, the header says the time of the pass. */}
          {noFault && (
            <CardMeta>
              Last pass <RelativeTime value={lastProbe} now={now} />
            </CardMeta>
          )}
        </>
      }
      action={action}
    >
      <RefreshError error={heldError(read, 'Supervision')} className="mb-1" />
      {noFault ? (
        <ul
          aria-label="Checks"
          className={`grid grid-cols-2 gap-x-2.5 gap-y-1.5 text-sm ${
            oneLineEach ? '@min-[117.5rem]/overview:grid-cols-1' : ''
          }`}
        >
          {passed.map((p) => (
            <li key={p.id} className="flex items-baseline gap-1.5">
              <Check
                aria-hidden
                className="size-3.5 shrink-0 self-center text-green-600 dark:text-green-400"
              />
              {p.label}
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ul className="divide-y divide-(--color-border)">
            {[...failed, ...notChecked, ...unknown].map((p) => (
              <Row key={p.id} probe={p} lastProbe={lastProbe} now={now} />
            ))}
          </ul>
          {passed.length > 0 && (
            <p className="py-row-6 flex items-baseline gap-1.5 text-sm text-(--color-text-secondary)">
              <CircleCheck
                aria-hidden
                className="size-4 shrink-0 self-center text-green-600 dark:text-green-400"
              />
              <span>
                {passed.length} {passed.length === 1 ? 'other passes' : 'others pass'}:{' '}
                {passed.map((p) => p.label).join(', ')}
              </span>
            </p>
          )}
        </>
      )}
    </OverviewCard>
  );
}
