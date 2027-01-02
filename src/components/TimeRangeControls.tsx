import { Button, TimeRangeSelect } from '@sckyzo/cosmos-react';
import { RANGES } from '../app/timeRange';
import { useRangeUrlSync, useTimeRange } from '../app/timeRangeContext';
import { ACTION_ICONS } from './actionIcons';
import { IconTip } from './IconTip';
import { useWindow } from './table/widths';

/**
 * The range shared by Overview, Host and Logs, and Pause / Resume, in the head of a page. It also
 * keeps the URL and the session's range in step, so a page without it leaves its URL alone. The
 * pause belongs to the page that holds it: the range is the only thing that carries between pages.
 * On a phone, Pause is its icon alone, so that the head takes no line more.
 */
export function TimeRangeControls({
  paused,
  onPaused,
}: {
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  const { range, setRange } = useTimeRange();
  const { phone } = useWindow();
  useRangeUrlSync();
  const Icon = paused ? ACTION_ICONS.unpause : ACTION_ICONS.pause;
  const word = paused ? 'Resume' : 'Pause';
  return (
    <>
      <TimeRangeSelect
        ranges={RANGES}
        value={range}
        onChange={setRange}
        {...(!phone && { paused, onPausedChange: onPaused })}
      />
      {phone && (
        <IconTip content={word}>
          <Button
            variant="secondary"
            shape="square"
            icon={Icon}
            aria-label={word}
            onClick={() => onPaused(!paused)}
          />
        </IconTip>
      )}
    </>
  );
}
