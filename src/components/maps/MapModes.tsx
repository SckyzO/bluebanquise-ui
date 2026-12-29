import { SegmentedControl } from '@sckyzo/cosmos-react';
import { MODE_LABELS, type MapMode } from './modes';

/**
 * The switch between the views of the map, beside the title of its card: it is taller than the title
 * and takes no more room. With a single view there is nothing to switch.
 */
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
    <span className="-my-1 inline-flex">
      <SegmentedControl
        aria-label="Map view"
        size="sm"
        options={modes.map((mode) => ({ value: mode, label: MODE_LABELS[mode] }))}
        value={value}
        onChange={onChange}
      />
    </span>
  );
}
