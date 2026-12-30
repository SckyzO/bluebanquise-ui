import { Input, SearchInput, Select } from '@sckyzo/cosmos-react';
import { ToggleChip } from '../../components/ToggleChip';
import { LOG_LEVELS, type LogLevel } from '../../data/logLevels';
import type { LogFilters as Filters } from './lines';

const everyOption = (label: string, values: string[]) => [
  { value: '', label },
  ...values.map((value) => ({ value, label: value })),
];

/** The filters of the Logs page. */
export function LogFilters({
  filters,
  onChange,
  groups,
  racks,
  units,
  hostError,
}: {
  filters: Filters;
  onChange: (next: Filters) => void;
  groups: string[];
  /** None on a site whose inventory gives no rack, which then has no such filter. */
  racks: string[];
  units: string[];
  hostError: string | null;
}) {
  const toggleLevel = (level: LogLevel) => {
    const next = new Set(filters.levels);
    if (!next.delete(level)) next.add(level);
    // The last level stays: no level at all would be a query that can show nothing.
    if (next.size > 0) onChange({ ...filters, levels: next });
  };
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Input
        label="Hosts"
        className="font-mono"
        placeholder="g04, c[001-016]"
        autoComplete="off"
        spellCheck={false}
        error={hostError ?? undefined}
        errorIcon
        value={filters.host}
        onChange={(e) => onChange({ ...filters, host: e.target.value })}
      />
      <Select
        label="Group"
        fullWidth={false}
        options={everyOption('Every group', groups)}
        value={filters.group}
        onChange={(e) => onChange({ ...filters, group: e.target.value })}
      />
      {racks.length > 0 && (
        <Select
          label="Rack"
          fullWidth={false}
          options={everyOption('Every rack', racks)}
          value={filters.rack}
          onChange={(e) => onChange({ ...filters, rack: e.target.value })}
        />
      )}
      <Select
        label="Unit"
        fullWidth={false}
        options={everyOption('Every unit', units)}
        value={filters.unit}
        onChange={(e) => onChange({ ...filters, unit: e.target.value })}
      />
      <div role="group" aria-label="Level" className="flex gap-2 pb-1">
        {LOG_LEVELS.map((level) => (
          <ToggleChip
            key={level}
            label={level}
            pressed={filters.levels.has(level)}
            onToggle={() => toggleLevel(level)}
          />
        ))}
      </div>
      <SearchInput
        data-shortcut-filter=""
        className="w-full sm:w-60"
        aria-label="Line contains"
        placeholder="Line contains"
        value={filters.contains}
        onChange={(contains) => onChange({ ...filters, contains })}
      />
    </div>
  );
}
