import { Input, Select } from '@sckyzo/cosmos-react';
import { LineFilters } from './LineFilters';
import type { LogFilters as Filters } from './lines';
import { everyOption } from './options';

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
      <LineFilters filters={filters} onChange={onChange} units={units} />
    </div>
  );
}
