import { OptionPicker, Toggle } from '@sckyzo/cosmos-react';
import { useId } from 'react';
import { useWindow } from '../../components/table/widths';
import { WIDGET_INFO, type WidgetId } from '../../components/widgetLines';
import { TILES_LOOKS, type TilesLook } from '../../config';
import { LOOK_LABELS } from '../settings/labels';
import { LookThumb } from './LookThumb';
import { NeedsRowsChoice } from './NeedsRowsChoice';
import { isCompact, useOverviewChoices } from './overviewChoices';
import { TilesColorChoice } from './TilesColorChoice';

const LOOK_WORDS: Record<TilesLook, string> = {
  bars: 'Under the number',
  rings: 'Beside the number',
  mixed: 'One per question',
  'bars-compact': 'Lower, no CPU, GPU',
  'rings-compact': 'Lower, no CPU, GPU',
};
const LOOKS = TILES_LOOKS.map((look) => ({
  id: look,
  label: LOOK_LABELS[look],
  desc: LOOK_WORDS[look],
  preview: <LookThumb look={look} />,
}));

/** How the tiles and the list look. */
export function DisplayLook() {
  const { look, cpuGpuTile, widgets, set } = useOverviewChoices();
  const title = useId();
  // The look changes nothing on a phone.
  const { phone } = useWindow();
  const has = (id: WidgetId) => widgets.some((line) => line.includes(id));
  const other = (['load', 'allocated'] as const).find(has);
  const noAllocated = !phone && isCompact(look);
  return (
    <div className="flex flex-col gap-4">
      {!phone && (
        <div className="border-b border-gray-200 pb-4 dark:border-gray-700">
          <p id={title} className="mb-2.5 text-sm font-medium">
            Charts in the tiles
          </p>
          <OptionPicker
            aria-labelledby={title}
            cols={3}
            options={LOOKS}
            value={look}
            onChange={(id) => set({ look: id as TilesLook })}
          />
        </div>
      )}
      <TilesColorChoice />
      <Toggle
        label="CPU and GPU tile"
        description={
          noAllocated
            ? 'Not in a compact look'
            : other && `${WIDGET_INFO[other].title} has both numbers too`
        }
        disabled={noAllocated}
        checked={cpuGpuTile && !noAllocated}
        onChange={(next) => set({ cpuGpuTile: next })}
      />
      <NeedsRowsChoice />
    </div>
  );
}
