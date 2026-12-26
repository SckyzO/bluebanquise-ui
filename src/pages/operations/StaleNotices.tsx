import { StaleBadge } from '@sckyzo/cosmos-react';
import { useTimeZone } from '../../app/time';
import { STALE_LABELS } from '../../components/staleLabels';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import { noFreshDataSince } from './missing';
import { NOW_SOURCE_NAMES, type StalePack } from './useOperations';

// What Now does without the source: its signals are left out, or its state unknown.
const LEFT_OUT: Record<StalePack['pack'], string> = {
  supervision: 'checks and maintenances are left out until it answers.',
  operation: 'power is shown as unknown.',
  slurm: 'drains and downs are left out until it answers.',
  alertmanager: 'alerts are left out until it answers.',
};

/**
 * For a source that had answered. Each host of Supervision has its own time: a pack whose worker is
 * stuck still reads those in maintenance when it is asked, and Now lists them.
 */
const LEFT_OUT_SINCE = {
  ...LEFT_OUT,
  supervision: 'checks and maintenances not read since are left out.',
};

function noticeOf({ pack, since, why }: StalePack, now: number, timeZone: string | undefined) {
  if (since === null) {
    const lead = why?.replace(/\.$/, '') ?? `${NOW_SOURCE_NAMES[pack]} has not answered yet`;
    return `${lead}: ${LEFT_OUT[pack]}`;
  }
  const lead = noFreshDataSince(NOW_SOURCE_NAMES[pack], since, now, timeZone);
  // Its last alerts stay, where the last state of a host does not.
  return pack === 'alertmanager' ? `${lead}.` : `${lead}: ${LEFT_OUT_SINCE[pack]}`;
}

const selectNow = (s: Snapshot) => s.now;

/** Above Now's table: a sentence and a stale badge for each source with no fresh data. */
export function StaleNotices({ stale }: { stale: StalePack[] }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (stale.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {stale.map((source) => (
        <li key={source.pack} className="flex flex-wrap items-center gap-2 text-sm">
          <span>{noticeOf(source, now, timeZone)}</span>
          {/* On the snapshot's clock, as the sentence: the two say the same age. */}
          <StaleBadge
            since={source.since}
            now={now}
            labels={STALE_LABELS}
            timeZone={timeZone}
            tooltip
          />
        </li>
      ))}
    </ul>
  );
}
