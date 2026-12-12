import { Button, Select } from '@sckyzo/cosmos-react';
import { Pause, Play } from 'lucide-react';
import { RANGES } from './ranges';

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
