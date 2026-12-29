import { TimeRangeSelect } from '@sckyzo/cosmos-react';
import { RANGES } from '../app/timeRange';
import { useRangeUrlSync, useTimeRange } from '../app/timeRangeContext';

/**
 * The range shared by Overview, Host and Logs, and Pause / Resume. It also keeps the URL and the
 * session's range in step, so a page without it leaves its URL alone. The pause belongs to the page
 * or the card that holds it: the range is the only thing that carries between pages.
 */
export function TimeRangeControls({
  paused,
  onPaused,
}: {
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  const { range, setRange } = useTimeRange();
  useRangeUrlSync();
  return (
    <TimeRangeSelect
      ranges={RANGES}
      value={range}
      onChange={setRange}
      paused={paused}
      onPausedChange={onPaused}
      size="sm"
    />
  );
}
