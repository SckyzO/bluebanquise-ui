import { ToggleChip } from '../../components/ToggleChip';
import { LOG_LEVELS, type LogLevel } from '../../data/logLevels';

/** The levels of the lines to show: a button for each. */
export function LevelChoice({
  levels,
  onChange,
}: {
  levels: ReadonlySet<LogLevel>;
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
          pressed={levels.has(level)}
          onToggle={() => toggle(level)}
        />
      ))}
    </div>
  );
}
