import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { PresetId } from '../../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { ringSpans, type TilePart } from './tileParts';
import { NestedRings, TileRing } from './TileRing';

const NODES: TilePart[] = [
  { label: 'Working', value: 9855, tone: 'good', shape: 'square' },
  { label: 'Down', value: 1, tone: 'bad', shape: 'diamond' },
];
const arcs = (container: HTMLElement) => [
  ...container.querySelectorAll<SVGCircleElement>('circle[stroke-dasharray]'),
];
/** The share of the ring that an arc has, in degrees. */
const spanOf = (arc: SVGCircleElement) => {
  const [on, length] = arc.getAttribute('stroke-dasharray')!.split(' ').map(Number);
  return Math.round((on! / length!) * 360);
};

describe('ringSpans', () => {
  it('gives a small part 6 degrees, and the whole turn with the gaps', () => {
    const spans = ringSpans([447, 1]);
    expect(spans[1]).toBe(6);
    expect(spans[0]! + spans[1]! + 2 * 5).toBeCloseTo(360);
    const five = ringSpans([9000, 1, 1, 1, 1]);
    expect(five.slice(1)).toEqual([6, 6, 6, 6]);
    expect(five.reduce((sum, span) => sum + span, 0) + 5 * 5).toBeCloseTo(360);
  });

  it('is a whole turn for one part, and nothing for none', () => {
    expect(ringSpans([5])).toEqual([360]);
    expect(ringSpans([])).toEqual([]);
  });

  it('keeps the shares of parts that are all large', () => {
    const [half, quarter, other] = ringSpans([2, 1, 1]);
    expect(half).toBeCloseTo(172.5);
    expect(quarter).toBeCloseTo(86.25);
    expect(other).toBeCloseTo(86.25);
  });
});

describe('TileRing', () => {
  it('has an arc for each part, one after the other', () => {
    const { container } = render(<TileRing parts={NODES} size={88} />);
    expect(arcs(container).map(spanOf)).toEqual([344, 6]);
    expect(arcs(container)[1]!.style.stroke).toContain('red');
    expect(container.querySelector('svg')).toHaveAttribute('width', '88');
    expect(screen.queryByText('Working')).toBeNull();
  });

  it('has stripes on a maintenance in another style, and over its arc alone', () => {
    const parts: TilePart[] = [
      { label: 'Assigned', value: 3, tone: 'warn', shape: 'square' },
      { label: 'Maint.', value: 2, tone: 'free', shape: 'hatched' },
    ];
    const stripes = (preset: PresetId) => {
      const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset, states: {} } };
      const { container } = render(
        <ConfigContext value={{ config, warning: null }}>
          <TileRing parts={parts} size={88} />
        </ConfigContext>
      );
      return [...container.querySelectorAll('[data-stripes]')];
    };
    expect(stripes('bluebanquise')).toHaveLength(0);
    const [drawn, ...others] = stripes('colorblind');
    expect(others).toHaveLength(0);
    const dashes = drawn!.getAttribute('stroke-dasharray')!.split(' ').map(Number);
    // Its first stripe is where its arc starts, and the last ends before the ring does.
    const [taken] = ringSpans([3, 2]);
    expect((dashes[1]! / dashes.at(-1)!) * 360).toBeCloseTo(taken! + 5);
    expect(dashes.slice(0, -1).reduce((sum, dash) => sum + dash, 0)).toBeLessThan(dashes.at(-1)!);
  });

  it('is gray with no part', () => {
    const { container } = render(<TileRing parts={[]} size={88} legend />);
    expect(arcs(container)).toEqual([]);
    expect(container.querySelectorAll('circle')).toHaveLength(1);
    expect(container).toHaveTextContent(/^$/);
  });

  it.each([true, false])('is read in words, once, with its legend %s', (legend) => {
    render(
      <a href="/slurm">
        <TileRing parts={NODES} size={56} legend={legend} />
      </a>
    );
    expect(screen.getByRole('link').textContent.includes('Working9')).toBe(legend);
    expect(screen.getByRole('link')).toHaveAccessibleName(/^Working 9\s855, Down 1$/);
  });
});

describe('NestedRings', () => {
  it('has the CPUs outside, and an empty ring for what is not known', () => {
    const { container, rerender } = render(<NestedRings cpu={81} gpu={50} size={88} />);
    expect(arcs(container).map(spanOf)).toEqual([292, 180]);
    const [cpu, gpu] = arcs(container).map((arc) => Number(arc.getAttribute('r')));
    expect(cpu).toBeGreaterThan(gpu!);
    rerender(<NestedRings cpu={81} gpu={null} size={88} />);
    expect(arcs(container)).toHaveLength(1);
    expect(container.querySelectorAll('circle')).toHaveLength(3);
  });
});
