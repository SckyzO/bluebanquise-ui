import { ToggleChip } from '../../components/ToggleChip';
import { LOG_LEVELS, type LogCounts, type LogLevel } from '../../data/logLevels';
import type { PolledAnswer } from '../../data/usePolledQuery';
import { LevelCount } from './LevelCount';

/** The levels of the lines to show: a button for each. */
export function LevelChoice({
  levels,
  counts,
  onChange,
}: {
  levels: ReadonlySet<LogLevel>;
  /** How many lines each has, where they are counted. */
  counts?: PolledAnswer<LogCounts>;
  onChange: (next: ReadonlySet<LogLevel>) => void;
}) {
  const toggle = (level: LogLevel) => {
    const next = new Set(levels);
    if (!next.delete(level)) next.add(level);
    // The last level stays: no level at all would be a query that can show nothing.
    if (next.size > 0) onChange(next);
  };
  return (
    <div role="group" aria-label="Level" className="flex flex-wrap gap-2">
      {LOG_LEVELS.map((level) => (
        <ToggleChip
          key={level}
          label={level}
          count={counts && <LevelCount level={level} counts={counts} />}
          pressed={levels.has(level)}
          onToggle={() => toggle(level)}
        />
      ))}
    </div>
  );
}
