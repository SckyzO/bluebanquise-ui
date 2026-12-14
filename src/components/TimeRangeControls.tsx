import { Button, Select } from '@sckyzo/cosmos-react';
import { Pause, Play } from 'lucide-react';
import { RANGES } from '../app/timeRange';
import { useTimeRange } from '../app/timeRangeContext';

/**
 * The range shared by Overview, Host and Logs, and Pause / Resume. The pause belongs to the page
 * that holds it: the range is the only thing that carries between pages.
 */
export function TimeRangeControls({
  paused,
  onPaused,
}: {
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  const { range, setRange } = useTimeRange();
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Time range"
        size="sm"
        fullWidth={false}
        options={RANGES}
        value={range}
        onChange={(e) => setRange(e.target.value)}
      />
      <Button
        variant="secondary"
        size="sm"
        icon={paused ? Play : Pause}
        onClick={() => onPaused(!paused)}
      >
        {paused ? 'Resume' : 'Pause'}
      </Button>
    </div>
  );
}
