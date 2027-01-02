import { SearchInput, Select } from '@sckyzo/cosmos-react';
import { LevelChoice } from './LevelChoice';
import type { LogFilters } from './lines';
import { everyOption } from './options';

/** The filters on what a line is, whatever its host: its unit, its level and its text. */
export function LineFilters({
  filters,
  onChange,
  units,
}: {
  filters: LogFilters;
  onChange: (next: LogFilters) => void;
  units: string[];
}) {
  return (
    <>
      <Select
        label="Unit"
        fullWidth={false}
        options={everyOption('Every unit', units)}
        value={filters.unit}
        onChange={(e) => onChange({ ...filters, unit: e.target.value })}
      />
      <div className="pb-1">
        <LevelChoice
          levels={filters.levels}
          onChange={(levels) => onChange({ ...filters, levels })}
        />
      </div>
      <SearchInput
        data-shortcut-filter=""
        className="w-full sm:w-60"
        aria-label="Line contains"
        placeholder="Line contains"
        value={filters.contains}
        onChange={(contains) => onChange({ ...filters, contains })}
      />
    </>
  );
}
