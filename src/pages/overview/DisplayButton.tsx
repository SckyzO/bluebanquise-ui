import { Button, OptionPicker, Popover, Toggle } from '@sckyzo/cosmos-react';
import { SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import { useWindow } from '../../components/table/widths';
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

/** The look of a secondary button of Cosmos, whose `Popover` makes its trigger itself. */
const TRIGGER =
  'inline-flex h-ctrl-32 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

const EDGE = 'border-gray-200 dark:border-gray-700';

/**
 * The five looks. A card does not give its words to a screen reader (SckyzO/cosmos#844): the group
 * has those of all of them.
 */
function LookPicker({ look, onPick }: { look: TilesLook; onPick: (look: TilesLook) => void }) {
  const title = useId();
  const words = useId();
  return (
    <div>
      <p id={title} className="mb-2.5 text-sm font-medium">
        Charts in the tiles
      </p>
      <OptionPicker
        aria-labelledby={title}
        aria-describedby={words}
        cols={3}
        options={LOOKS}
        value={look}
        onChange={(id) => onPick(id as TilesLook)}
      />
      <p id={words} hidden>
        {LOOKS.map(({ label, desc }) => `${label}: ${desc}.`).join(' ')}
      </p>
    </div>
  );
}

/** What a person changes on the first row and the list: at once, and in their browser alone. */
export function DisplayButton() {
  const { look, cpuGpuTile, set, isKept, forget } = useOverviewChoices();
  // The look changes nothing on a phone.
  const { phone } = useWindow();
  const noAllocated = !phone && isCompact(look);
  return (
    <Popover>
      <Popover.Trigger className={TRIGGER}>
        <SlidersHorizontal aria-hidden="true" className="size-3.5" />
        Display
      </Popover.Trigger>
      <Popover.Content
        align="end"
        aria-label="Display"
        width="w-[min(420px,calc(100vw-2rem))]"
        padding="p-5"
      >
        <div className="flex flex-col gap-4">
          {!phone && (
            <div className={`border-b pb-4 ${EDGE}`}>
              <LookPicker look={look} onPick={(next) => set({ look: next })} />
            </div>
          )}
          <TilesColorChoice />
          <Toggle
            label="CPU and GPU tile"
            description={
              noAllocated ? 'Not in a compact look' : 'Load and power has both numbers too'
            }
            disabled={noAllocated}
            checked={cpuGpuTile && !noAllocated}
            onChange={(next) => set({ cpuGpuTile: next })}
          />
          <NeedsRowsChoice />
          <div
            className={`flex flex-wrap items-center justify-between gap-2 border-t pt-3 ${EDGE}`}
          >
            <p className="text-xs text-(--color-text-muted)">Kept in this browser, for you alone</p>
            <Button
              variant="ghost"
              size="sm"
              // Its text, and not its padding, is in line with the edges of the menu.
              className="-mx-3"
              disabled={!isKept}
              onClick={(e) => {
                // It is disabled by its own click, which would leave the focus nowhere.
                e.currentTarget.closest<HTMLElement>('[role="dialog"]')?.focus();
                forget();
              }}
            >
              Back to the site&apos;s choice
            </Button>
          </div>
        </div>
      </Popover.Content>
    </Popover>
  );
}
