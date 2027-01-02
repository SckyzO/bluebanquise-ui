import { SegmentedControl } from '@sckyzo/cosmos-react';
import { TriangleAlert } from 'lucide-react';
import type { RefObject } from 'react';
import { LAYER_LABELS, type Layer } from '../../../components/mapLayers';

const LAYERS = Object.keys(LAYER_LABELS) as Layer[];

/** The layer whose states a style is edited or shown for. `warned`: those with a warning on them. */
export function LayerControl({
  id,
  value,
  onChange,
  warned,
  ref,
}: {
  id: string;
  value: Layer;
  onChange: (layer: Layer) => void;
  warned?: (layer: Layer) => boolean;
  ref?: RefObject<HTMLButtonElement | HTMLSelectElement | null>;
}) {
  // Five layers do not fit a phone's width as a segmented control: a menu there, which shows no
  // badge, so the warning is in its words, and as wide as the section.
  return (
    <div className="sm:w-fit">
      <SegmentedControl
        id={id}
        aria-label="Layer"
        narrow="select"
        fullWidth
        value={value}
        onChange={onChange}
        ref={ref}
        options={LAYERS.map((l) => ({
          value: l,
          label: LAYER_LABELS[l],
          ...(warned?.(l) === true && {
            badge: <TriangleAlert aria-label="Warning" role="img" className="size-3.5" />,
            narrowLabel: `${LAYER_LABELS[l]} (warning)`,
          }),
        }))}
      />
    </div>
  );
}
