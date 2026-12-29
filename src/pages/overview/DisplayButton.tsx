import { Button, Popover, SegmentedControl, Toggle } from '@sckyzo/cosmos-react';
import { SlidersHorizontal } from 'lucide-react';
import { useId } from 'react';
import type { NeedsRows } from '../../config';
import { useOverviewChoices } from './overviewChoices';

const ROWS: { value: `${NeedsRows}`; label: string }[] = [
  { value: '5', label: '5' },
  { value: '10', label: '10' },
];

/** The look of a secondary button of Cosmos, whose `Popover` makes its trigger itself. */
const TRIGGER =
  'inline-flex h-ctrl-32 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-xs font-medium whitespace-nowrap text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700';

const RULE = 'border-t border-gray-200 dark:border-gray-700';

/** What a person changes on the first row and the list: at once, and in their browser alone. */
export function DisplayButton() {
  const { cpuGpuTile, alertsRed, needsRows, set, isKept, forget } = useOverviewChoices();
  const rowsLabel = useId();
  const rowsHelp = useId();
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
          <Toggle
            label="Color the Firing alerts tile"
            description="Red when a critical alert fires"
            checked={alertsRed}
            onChange={(next) => set({ alertsRed: next })}
          />
          <Toggle
            label="CPU and GPU tile"
            description="Load and power has both numbers too"
            checked={cpuGpuTile}
            onChange={(next) => set({ cpuGpuTile: next })}
          />
          <div className="flex items-center justify-between gap-6">
            <div className="min-w-0">
              <p id={rowsLabel} className="text-sm font-medium">
                Rows in What needs someone
              </p>
              <p id={rowsHelp} className="text-xs text-(--color-text-muted)">
                5 brings the map and the charts up
              </p>
            </div>
            <SegmentedControl
              size="sm"
              aria-labelledby={rowsLabel}
              aria-describedby={rowsHelp}
              options={ROWS}
              value={`${needsRows}`}
              onChange={(next) => set({ needsRows: Number(next) as NeedsRows })}
            />
          </div>
          <div className={`flex flex-wrap items-center justify-between gap-2 pt-3 ${RULE}`}>
            <p className="text-xs text-(--color-text-muted)">Kept in this browser, for you alone</p>
            <Button
              variant="ghost"
              size="sm"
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
