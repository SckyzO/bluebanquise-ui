import { SearchInput, SegmentedControl, Tag } from '@sckyzo/cosmos-react';
import { useRef } from 'react';
import { ToggleChip } from '../../components/ToggleChip';
import { SEVERITY } from '../../components/severity';
import type { AlertsGroupBy } from '../../config';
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

const GROUP_BY: { value: AlertsGroupBy; label: string }[] = [
  { value: 'name', label: 'By name' },
  { value: 'cause', label: 'By cause' },
];

/**
 * Severity chips (pressed ones show a check, not only a color), the state, the label filters a
 * link set (removable tags), a search, and what groups the alerts, which filters none.
 */
export function AlertFilters({
  filter,
  onChange,
  groupBy,
  onGroupBy,
}: {
  filter: AlertFilter;
  onChange: (next: AlertFilter) => void;
  groupBy: AlertsGroupBy;
  onGroupBy: (next: AlertsGroupBy) => void;
}) {
  const toggle = (severity: Alert['severity']) => {
    const next = new Set(filter.severities);
    if (!next.delete(severity)) next.add(severity);
    onChange({ ...filter, severities: next });
  };
  // Removing a tag takes away the button that has the focus: it goes to the next tag, else the
  // previous one, else the search.
  const tags = useRef(new Map<HostLabel, HTMLElement>());
  const search = useRef<HTMLInputElement>(null);
  const remove = (label: HostLabel) => {
    const set = FILTER_LABELS.filter((l) => filter[l] !== undefined);
    const at = set.indexOf(label);
    const neighbour = set[at + 1] ?? set[at - 1];
    (neighbour === undefined ? search.current : tags.current.get(neighbour))?.focus();
    onChange({ ...filter, [label]: undefined });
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
      <SegmentedControl
        aria-label="Group"
        size="sm"
        options={GROUP_BY}
        value={groupBy}
        onChange={onGroupBy}
      />
      {FILTER_LABELS.map((label) => {
        const value = filter[label];
        if (value === undefined) return null;
        return (
          <Tag
            key={label}
            ref={(el) => {
              if (el === null) tags.current.delete(label);
              else tags.current.set(label, el);
            }}
            onRemove={() => remove(label)}
          >
            {LABEL_NAME[label]} {value}
          </Tag>
        );
      })}
      <SearchInput
        data-shortcut-filter=""
        className="ms-auto w-full sm:w-72"
        ref={search}
        aria-label="Filter alerts"
        placeholder="Filter by host, alert name or text"
        value={filter.query}
        onChange={(query) => onChange({ ...filter, query })}
      />
    </div>
  );
}
