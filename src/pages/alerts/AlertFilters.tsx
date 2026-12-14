import { SearchInput, SegmentedControl, Tag } from '@sckyzo/cosmos-react';
import { ToggleChip } from '../../components/ToggleChip';
import { SEVERITY } from '../../components/severity';
import type { Alert } from '../../data/model';
import { FILTER_LABELS, SEVERITIES, type AlertFilter, type StateFilter } from './groups';
import type { HostLabel } from './related';

const LABEL_NAME: Record<HostLabel, string> = {
  rack: 'Rack',
  group: 'Group',
  hw: 'Hardware',
  partition: 'Partition',
};

const STATES: { value: StateFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'firing', label: 'Firing' },
  { value: 'pending', label: 'Pending' },
  { value: 'silenced', label: 'Silenced' },
  { value: 'inhibited', label: 'Inhibited' },
];

/**
 * Severity chips (pressed ones show a check, not only a color), the state, the label filters a
 * link set (removable tags), and a search.
 */
export function AlertFilters({
  filter,
  onChange,
}: {
  filter: AlertFilter;
  onChange: (next: AlertFilter) => void;
}) {
  const toggle = (severity: Alert['severity']) => {
    const next = new Set(filter.severities);
    if (!next.delete(severity)) next.add(severity);
    onChange({ ...filter, severities: next });
  };
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div role="group" aria-label="Severity" className="flex flex-wrap gap-2">
        {SEVERITIES.map((severity) => {
          const { label, icon } = SEVERITY[severity];
          return (
            <ToggleChip
              key={severity}
              label={label}
              icon={icon}
              pressed={filter.severities.has(severity)}
              onToggle={() => toggle(severity)}
            />
          );
        })}
      </div>
      <SegmentedControl
        aria-label="State"
        size="sm"
        options={STATES}
        value={filter.state}
        onChange={(state) => onChange({ ...filter, state })}
      />
      {FILTER_LABELS.map((label) => {
        const value = filter[label];
        if (value === undefined) return null;
        return (
          <Tag key={label} onRemove={() => onChange({ ...filter, [label]: undefined })}>
            {LABEL_NAME[label]} {value}
          </Tag>
        );
      })}
      {/* The marker sits on a wrapper: SearchInput does not pass a data attribute to its input. */}
      <div data-shortcut-filter="" className="ms-auto w-full sm:w-72">
        <SearchInput
          aria-label="Filter alerts"
          placeholder="Filter by host, alert name or text"
          value={filter.query}
          onChange={(query) => onChange({ ...filter, query })}
        />
      </div>
    </div>
  );
}
