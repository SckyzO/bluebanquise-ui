// The colors and the shapes of the tiles of the Overview in each style of the node map. A table of its
// own and not the looks of the map: here the part of a bar is filled where the map has a hollow mark.
import type { KpiCardIntent, NodeGridIntent } from '@sckyzo/cosmos-react';
import type { PresetId } from '../../components/nodeMapStyle';
import { TONE_COLOR, type StateTone, type TilePart, type Tone } from './tileParts';
import type { TileState } from './tileStates';

/** `intent` is the color of the mark in a legend: the one of the map, or null for one the map lacks. */
type ToneLook = { color: string; intent: NodeGridIntent | null };

const BLUEBANQUISE: Record<StateTone, ToneLook> = {
  good: { color: TONE_COLOR.good, intent: 'success' },
  free: { color: TONE_COLOR.free, intent: 'info' },
  warn: { color: TONE_COLOR.warn, intent: 'warning' },
  bad: { color: TONE_COLOR.bad, intent: 'danger' },
  quiet: { color: TONE_COLOR.quiet, intent: 'neutral' },
};

const own = (color: string): ToneLook => ({ color, intent: null });
// The grays are in index.css, where a theme changes them.
const FINE = own('var(--tile-gray-fine)');
const FREE = own('var(--tile-gray-free)');

const TONES: Record<PresetId, Record<StateTone, ToneLook>> = {
  bluebanquise: BLUEBANQUISE,
  colorblind: {
    good: { color: 'var(--color-blue-500)', intent: 'info' },
    free: own('#a9d3ff'),
    warn: BLUEBANQUISE.warn,
    bad: { color: 'var(--color-category-orange)', intent: 'orange' },
    quiet: BLUEBANQUISE.quiet,
  },
  contrast: { ...BLUEBANQUISE, good: FINE, free: FREE },
  shapes: {
    good: FINE,
    free: FREE,
    warn: own('var(--tile-gray-strong)'),
    bad: own('var(--tile-gray-strongest)'),
    quiet: BLUEBANQUISE.quiet,
  },
};

const isState = (tone: Tone): tone is StateTone => tone !== 'cpu' && tone !== 'gpu';

/** The color of a tone; the CPUs and the GPUs, which are no state, keep theirs in every style. */
export const toneColor = (preset: PresetId, tone: Tone): string =>
  isState(tone) ? TONES[preset][tone].color : TONE_COLOR[tone];

export const toneIntent = (preset: PresetId, tone: StateTone): NodeGridIntent | null =>
  TONES[preset][tone].intent;

/** How a part is drawn. Colorblind-safe has a maintenance in amber, as its map does. */
export function partLook(
  preset: PresetId,
  { tone, shape }: Pick<TilePart, 'tone' | 'shape'>
): { tone: Tone; color: string; hatched: boolean } {
  const isHatched = shape === 'hatched';
  const drawn = preset === 'colorblind' && isHatched && tone === 'free' ? 'warn' : tone;
  return {
    tone: drawn,
    color: toneColor(preset, drawn),
    // Two parts side by side can have the same color or close grays. BlueBanquise keeps its plain bars.
    hatched: preset !== 'bluebanquise' && isHatched,
  };
}

/** The stripes over a hatched part. */
export const STRIPES =
  'repeating-linear-gradient(135deg, rgb(0 0 0 / 0.6) 0 2px, transparent 2px 5px)';

const STATE_TONE = { danger: 'bad', warning: 'warn', success: 'good' } as const;
const STATE_SHAPE = { danger: 'diamond', warning: 'triangle', success: 'check' } as const;
const STATE_WORD = { danger: 'Critical', warning: 'Warning', success: 'OK' } as const;

/** The shape beside the name of a tile, with its word; none in the default style. */
export const stateShape = (preset: PresetId, state: TileState) =>
  preset === 'bluebanquise'
    ? null
    : {
        shape: STATE_SHAPE[state],
        word: STATE_WORD[state],
        color: toneColor(preset, STATE_TONE[state]),
      };

// `KpiCard` has no orange intent for a critical state: the tile has its own values of the red ones.
// On this fill, the orange of a light theme is too pale for small words: they take the next one.
const ORANGE =
  '[--color-red-50:var(--color-orange-50)] [--color-red-300:var(--color-orange-300)] [--color-red-400:var(--color-orange-400)] [--color-red-500:var(--color-orange-500)] [--color-red-700:var(--color-orange-800)]';
// The ring is inside the border, so that the row does not grow with it.
const THICK = 'border-red-500! bg-red-500/20! inset-ring inset-ring-red-500';
// The red of the small words in a light theme is too pale on that fill too, on the sand theme first.
const DARKER_RED = '[--color-red-700:var(--color-red-800)]';

/**
 * How a tile shows its state: `state` is null for a tile that does not tell it, `intent` is then the
 * color of its number and of its border.
 */
export function tileFill(
  preset: PresetId,
  state: TileState | null,
  intent?: KpiCardIntent
): { filled: boolean; intent: KpiCardIntent | undefined; className: string } {
  if (preset === 'shapes') return { filled: false, intent: undefined, className: '' };
  const filled = state !== null && !(preset === 'contrast' && state === 'success');
  const shown = filled ? state : intent;
  if (preset === 'bluebanquise') return { filled, intent: shown, className: '' };
  const isCritical = shown === 'danger';
  return {
    filled,
    intent: preset === 'colorblind' && shown === 'success' ? 'info' : shown,
    className: [
      ...(isCritical && preset === 'colorblind' ? [ORANGE] : []),
      ...(isCritical && filled ? [THICK] : []),
      ...(isCritical && filled && preset === 'contrast' ? [DARKER_RED] : []),
    ].join(' '),
  };
}
