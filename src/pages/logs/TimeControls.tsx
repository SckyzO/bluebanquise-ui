import { Button, Select } from '@sckyzo/cosmos-react';
import { Pause, Play } from 'lucide-react';

// eslint-disable-next-line react-refresh/only-export-components
export const RANGES = [
  { value: '5m', label: 'Last 5 minutes', ms: 300_000 },
  { value: '15m', label: 'Last 15 minutes', ms: 900_000 },
  { value: '1h', label: 'Last hour', ms: 3_600_000 },
  { value: '6h', label: 'Last 6 hours', ms: 21_600_000 },
  { value: '24h', label: 'Last 24 hours', ms: 86_400_000 },
  { value: '7d', label: 'Last 7 days', ms: 604_800_000 },
];

/** How far back the Logs page asks, and Pause / Resume of the tail that follows. */
export function TimeControls({
  range,
  onRange,
  paused,
  onPaused,
}: {
  range: string;
  onRange: (range: string) => void;
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Time range"
        size="sm"
        fullWidth={false}
        options={RANGES}
        value={range}
        onChange={(e) => onRange(e.target.value)}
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
