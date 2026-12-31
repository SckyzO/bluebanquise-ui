import { SegmentedControl } from '@sckyzo/cosmos-react';
import { useId } from 'react';
import { OVERVIEW, TILES_COLOR_OPTIONS, TILES_COLOR_WORDS } from '../settings/labels';
import { useOverviewChoices } from './overviewChoices';

/** Which tiles take the color of their state. On a phone, the choice goes under its words. */
export function TilesColorChoice() {
  const { tilesColor, set } = useOverviewChoices();
  const label = useId();
  const help = useId();
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p id={label} className="text-sm font-medium">
          {OVERVIEW.tilesColor}
        </p>
        <p id={help} className="text-xs text-(--color-text-muted)">
          {TILES_COLOR_WORDS}
        </p>
      </div>
      <SegmentedControl
        size="sm"
        aria-labelledby={label}
        aria-describedby={help}
        options={TILES_COLOR_OPTIONS}
        value={tilesColor}
        onChange={(next) => set({ tilesColor: next })}
      />
    </div>
  );
}
