import { AlertBanner, Button } from '@sckyzo/cosmos-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { focusPageHeading } from '../../app/focus';
import { formatWhen, useTimeZone } from '../../app/time';
import type { LogLine } from '../../data/model';
import { selectNow, useSnapshot } from '../../data/source';

const MINUTE_MS = 60_000;

/**
 * Over a view of logs, oldest first: when lines of an outage of Loki may not be in it, and a button
 * that asks again. Nothing when the view keeps `most` lines and they all come after the outage: the
 * missing ones would not show.
 */
export function MissingLines({
  missing,
  lines,
  most,
  onAgain,
}: {
  missing: { from: number; to: number } | null;
  lines: readonly LogLine[];
  most: number;
  onAgain(): void;
}) {
  const now = useSnapshot(selectNow);
  const timeZone = useTimeZone();
  if (missing === null) return null;
  const oldest = lines.at(-most);
  if (oldest !== undefined && oldest.ts > missing.to) return null;
  const from = formatWhen(missing.from, now, timeZone);
  // The end of its minute: the time is written without its seconds.
  const to = formatWhen(Math.ceil(missing.to / MINUTE_MS) * MINUTE_MS, now, timeZone);
  return (
    <AlertBanner
      intent="warning"
      action={
        <Button
          variant="secondary"
          size="sm"
          icon={ACTION_ICONS.readAgain}
          onClick={() => {
            // The banner goes with the answer: the focus would be lost with its button.
            focusPageHeading();
            onAgain();
          }}
        >
          Read again
        </Button>
      }
    >
      Lines from {from} to {to} may be missing.{' '}
      <span className="font-normal">BBUI could not read Loki then.</span>
    </AlertBanner>
  );
}
