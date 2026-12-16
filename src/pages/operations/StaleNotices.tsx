import { StaleBadge } from '@sckyzo/cosmos-react';
import { formatWhen, useTimeZone } from '../../app/time';
import { STALE_LABELS } from '../../components/staleLabels';
import type { Snapshot } from '../../data/model';
import { useSnapshot } from '../../data/source';
import type { StalePack } from './useOperations';

const NAMES: Record<StalePack['pack'], string> = {
  supervision: 'Supervision',
  operation: 'Operation',
  slurm: 'Slurm',
};

// What Now does without the pack: its signals are left out, or its state unknown.
const LEFT_OUT: Record<StalePack['pack'], string> = {
  supervision: 'checks and maintenances are left out until it answers.',
  operation: 'power is shown as unknown.',
  slurm: 'drains and downs are left out until it answers.',
};

const selectNow = (s: Snapshot) => s.now;

/** Above Now's table: a sentence and a stale badge for each pack with no fresh data. */
export function StaleNotices({ stale }: { stale: StalePack[] }) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (stale.length === 0) return null;
  return (
    <ul className="flex flex-col gap-2">
      {stale.map(({ pack, since }) => (
        <li key={pack} className="flex flex-wrap items-center gap-2 text-sm">
          <span>
            {since === null
              ? `${NAMES[pack]} has not answered yet: `
              : `${NAMES[pack]} has no fresh data since ${formatWhen(since, now, timeZone)}: `}
            {LEFT_OUT[pack]}
          </span>
          {/* On the snapshot's clock, as the sentence: the two say the same age. */}
          <StaleBadge since={since} now={now} labels={STALE_LABELS} timeZone={timeZone} tooltip />
        </li>
      ))}
    </ul>
  );
}
