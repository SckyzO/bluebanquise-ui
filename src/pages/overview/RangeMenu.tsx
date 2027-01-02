// The range of the charts of the Overview, and their pause, in the head of each card that follows
// them.
import { Button, IconButton, Menu } from '@sckyzo/cosmos-react';
import { ACTION_ICONS } from '../../components/actionIcons';
import { IconTip } from '../../components/IconTip';
import { usePreferences } from '../../app/preferencesContext';
import { findRange, rangePhrase, RANGES } from '../../app/timeRange';
import { useRangeUrlSync, useTimeRange } from '../../app/timeRangeContext';
import { useWindow } from '../../components/table/widths';

/** Keeps the range in the URL: once for the page, however many cards follow it. */
export function RangeInUrl() {
  useRangeUrlSync();
  return null;
}

/** One range for these cards, a host's page and Logs, and what makes it the one of the Profile. */
export function RangeMenu() {
  const { range, setRange } = useTimeRange();
  const { preferences, setPreference } = usePreferences();
  const { phone } = useWindow();
  const { label } = findRange(range)!;
  const start = preferences.charts.defaultRange;
  return (
    <Menu align={phone ? 'start' : 'end'}>
      <Menu.Trigger
        variant="secondary"
        size="sm"
        icon={ACTION_ICONS.timeRange}
        className="shrink-0"
        aria-label={`Time range: ${label}`}
      >
        {label}
      </Menu.Trigger>
      <Menu.Content width="w-72">
        <Menu.Group label="Overview, Host and Logs show">
          {RANGES.map((one) => (
            <Menu.RadioItem
              key={one.value}
              checked={one.value === range}
              onSelect={() => setRange(one.value)}
            >
              {one.label}
            </Menu.RadioItem>
          ))}
        </Menu.Group>
        <Menu.Separator />
        <Menu.Item
          disabled={range === start}
          description={
            range === start
              ? 'They already open at this range'
              : `They open at it, not at the ${rangePhrase(start)}`
          }
          onSelect={() => setPreference('charts', { defaultRange: range })}
        >
          Make it my default
        </Menu.Item>
      </Menu.Content>
    </Menu>
  );
}

/** `small`: an icon alone, in a card of one place. */
export function PauseButton({
  paused,
  onPaused,
  small,
}: {
  paused: boolean;
  onPaused: (paused: boolean) => void;
  small: boolean;
}) {
  const Icon = paused ? ACTION_ICONS.unpause : ACTION_ICONS.pause;
  const word = paused ? 'Resume' : 'Pause';
  const toggle = () => onPaused(!paused);
  return small ? (
    <IconTip content={word}>
      <IconButton size="sm" variant="outline" aria-label={word} onClick={toggle}>
        <Icon aria-hidden />
      </IconButton>
    </IconTip>
  ) : (
    <Button variant="secondary" size="sm" icon={Icon} onClick={toggle}>
      {word}
    </Button>
  );
}
