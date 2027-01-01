import type { PresetId } from '../../components/nodeMapStyle';
import type { Stage } from './types';

type Color = 'danger' | 'warning' | 'info' | 'success';

const USUAL: Record<Stage, Color> = {
  detected: 'danger',
  taken: 'warning',
  maintenance: 'info',
  back: 'success',
};
// Its map has a maintenance in amber, and blue for what is fine.
const COLORBLIND: Record<Stage, Color> = { ...USUAL, maintenance: 'warning' };

/** Each stage's color on its counter, whose dots take the colors of the style (`DOT_COLORS`). */
export const stageIntent = (preset: PresetId, stage: Stage): Color =>
  (preset === 'colorblind' ? COLORBLIND : USUAL)[stage];

const BADGES: Record<PresetId, Record<Stage, Color | 'neutral'>> = {
  bluebanquise: USUAL,
  // The red of this one is made orange (`ORANGE`).
  colorblind: { ...COLORBLIND, back: 'info' },
  contrast: { ...USUAL, back: 'neutral' },
  shapes: { detected: 'neutral', taken: 'neutral', maintenance: 'neutral', back: 'neutral' },
};

/** Its color on its badge in the table, beside its word. */
export const stageBadge = (preset: PresetId, stage: Stage): Color | 'neutral' =>
  BADGES[preset][stage];
