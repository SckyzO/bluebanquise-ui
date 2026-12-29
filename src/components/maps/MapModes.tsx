import { SegmentedControl } from '@sckyzo/cosmos-react';
import { MODE_LABELS, type MapMode } from './mapModes';

/** The switch between the views of the map. With a single one there is nothing to switch. */
export function MapModes({
  modes,
  value,
  onChange,
}: {
  modes: readonly MapMode[];
  value: MapMode;
  onChange: (mode: MapMode) => void;
}) {
  if (modes.length < 2) return null;
  return (
    <SegmentedControl
      aria-label="Map view"
      size="sm"
      options={modes.map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))}
      value={value}
      onChange={onChange}
    />
  );
}
