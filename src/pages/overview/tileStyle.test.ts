import { describe, expect, it } from 'vitest';
import { PRESET_IDS, presetLook } from '../../components/nodeMapStyle';
import { TONE_COLOR } from './tileParts';
import { partLook, stateShape, tileFill, toneColor, toneIntent } from './tileStyle';

const STATES = ['danger', 'warning', 'success'] as const;

describe('the colors of the parts', () => {
  it('are those of today with BlueBanquise, and plain', () => {
    for (const tone of ['good', 'free', 'warn', 'bad', 'quiet', 'cpu', 'gpu'] as const) {
      expect(toneColor('bluebanquise', tone)).toBe(TONE_COLOR[tone]);
    }
    expect(partLook('bluebanquise', { tone: 'free', shape: 'hatched' })).toEqual({
      tone: 'free',
      color: TONE_COLOR.free,
      hatched: false,
    });
  });

  it('keep the CPUs and the GPUs in every style', () => {
    for (const preset of PRESET_IDS) {
      expect(toneColor(preset, 'cpu')).toBe(TONE_COLOR.cpu);
      expect(toneColor(preset, 'gpu')).toBe(TONE_COLOR.gpu);
    }
  });

  // Shapes only has grays of its own, or a bar could not show its parts.
  it.each(['bluebanquise', 'colorblind', 'contrast'] as const)(
    'have an error as on the map with %s',
    (preset) => {
      expect(toneIntent(preset, 'bad')).toBe(presetLook(preset, 'fed', 'error').intent);
    }
  );

  it('have a node that is OK as on the map: blue with Colorblind-safe, gray with High contrast', () => {
    expect(toneIntent('colorblind', 'good')).toBe(presetLook('colorblind', 'fed', 'ok').intent);
    expect(toneColor('colorblind', 'good')).toBe('var(--color-blue-500)');
    expect(presetLook('contrast', 'fed', 'ok').intent).toBe('neutral');
    expect(toneColor('contrast', 'good')).toContain('gray');
  });

  it('are all grays with Shapes only, one for each tone', () => {
    const colors = (['good', 'free', 'warn', 'bad', 'quiet'] as const).map((tone) =>
      toneColor('shapes', tone)
    );
    for (const color of colors) expect(color).toContain('gray');
    expect(new Set(colors).size).toBe(5);
  });

  it('have a maintenance hatched, and amber with Colorblind-safe as on the map', () => {
    const maintenance = { tone: 'free', shape: 'hatched' } as const;
    expect(partLook('colorblind', maintenance)).toMatchObject({ tone: 'warn', hatched: true });
    expect(partLook('contrast', maintenance)).toMatchObject({ tone: 'free', hatched: true });
    expect(partLook('shapes', maintenance)).toMatchObject({ tone: 'free', hatched: true });
    expect(partLook('colorblind', { tone: 'free', shape: 'square' }).tone).toBe('free');
  });
});

describe('the shape of a state', () => {
  it('is none with BlueBanquise, whose tiles do not change', () => {
    for (const state of STATES) expect(stateShape('bluebanquise', state)).toBeNull();
  });

  it.each(['colorblind', 'contrast', 'shapes'] as const)('has its word with %s', (preset) => {
    expect(STATES.map((state) => stateShape(preset, state))).toMatchObject([
      { shape: 'diamond', word: 'Critical' },
      { shape: 'triangle', word: 'Warning' },
      { shape: 'check', word: 'OK' },
    ]);
  });
});

describe('the fill of a tile', () => {
  const of = (preset: Parameters<typeof tileFill>[0]) =>
    STATES.map((state) => {
      const { filled, intent, className } = tileFill(preset, state, 'neutral');
      return [filled, intent, className.includes('inset-ring')];
    });

  it('is red, orange or green with BlueBanquise', () => {
    expect(of('bluebanquise')).toEqual([
      [true, 'danger', false],
      [true, 'warning', false],
      [true, 'success', false],
    ]);
  });

  it('is dark orange with a thick border, yellow or blue with Colorblind-safe', () => {
    expect(of('colorblind')).toEqual([
      [true, 'danger', true],
      [true, 'warning', false],
      [true, 'info', false],
    ]);
    expect(tileFill('colorblind', 'danger').className).toContain('orange');
  });

  it('is red with a thick border, or orange, with High contrast, and none for what is fine', () => {
    expect(of('contrast')).toEqual([
      [true, 'danger', true],
      [true, 'warning', false],
      [false, 'neutral', false],
    ]);
    expect(tileFill('contrast', 'danger').className).not.toContain('orange');
  });

  it('darkens the red words on the thick fill of High contrast, and nowhere else', () => {
    const darker = '[--color-red-700:var(--color-red-800)]';
    expect(tileFill('contrast', 'danger').className).toContain(darker);
    expect(tileFill('contrast', null, 'danger').className).not.toContain(darker);
    expect(tileFill('bluebanquise', 'danger').className).toBe('');
  });

  it('is none with Shapes only', () => {
    expect(of('shapes')).toEqual(STATES.map(() => [false, undefined, false]));
  });
});

describe('a tile that does not tell its state', () => {
  it('keeps its red number and border, in the colors of the style', () => {
    expect(tileFill('contrast', null, 'danger')).toEqual({
      filled: false,
      intent: 'danger',
      className: '',
    });
    const safe = tileFill('colorblind', null, 'danger');
    expect(safe).toMatchObject({ filled: false, intent: 'danger' });
    expect(safe.className).toContain('orange');
    expect(safe.className).not.toContain('inset-ring');
    // The square of its icon too, in a light theme.
    expect(safe.className).toContain('[--color-red-50:var(--color-orange-50)]');
    expect(tileFill('shapes', null, 'danger').intent).toBeUndefined();
  });

  it('keeps its amber, but with Shapes only', () => {
    expect(tileFill('colorblind', null, 'warning').intent).toBe('warning');
    expect(tileFill('contrast', null, 'warning').intent).toBe('warning');
    expect(tileFill('shapes', null, 'warning').intent).toBeUndefined();
  });
});
