import { render } from '@testing-library/react';
import { nodeGridStateClass } from '@sckyzo/cosmos-react';
import { describe, expect, it } from 'vitest';
import { StateMark } from './StateMark';

const draw = (look: Parameters<typeof StateMark>[0]['look']) => {
  const { container } = render(<StateMark look={look} />);
  const box = container.firstElementChild as HTMLElement;
  return { box, mark: box.firstElementChild as HTMLElement };
};

describe('StateMark', () => {
  it('draws a circle round and a diamond turned, with the angles of NodeGrid', () => {
    const circle = draw({ intent: 'neutral', shape: 'circle' }).mark;
    expect(circle.classList.contains('rounded-full')).toBe(true);
    const diamond = draw({ intent: 'danger', shape: 'diamond' }).mark;
    expect(diamond.classList.contains('rotate-45')).toBe(true);
    expect(diamond.classList.contains('[--node-grid-half-angle:135deg]')).toBe(true);
    expect(diamond.classList.contains('[--node-grid-hatch-angle:90deg]')).toBe(true);
  });

  it('draws a dashed mark smaller than its box', () => {
    const solid = draw({ intent: 'neutral' }).mark;
    const dashed = draw({ intent: 'neutral', fill: 'dashed' }).mark;
    expect(solid.classList.contains('size-full')).toBe(true);
    expect(dashed.classList.contains('size-full')).toBe(false);
    expect(dashed.className).toContain('border-dashed');
    expect(dashed.className).toMatch(/size-\[75%\]/);
  });

  it('sizes each shape as NodeGrid does, in proportion to the box', () => {
    const size = (look: Parameters<typeof draw>[0]) =>
      [...draw(look).mark.classList].find((c) => c.startsWith('size-'));
    expect(size({ intent: 'neutral' })).toBe('size-full');
    expect(size({ intent: 'neutral', shape: 'circle' })).toBe('size-[88%]');
    expect(size({ intent: 'danger', shape: 'diamond' })).toBe('size-[62.5%]');
    expect(size({ intent: 'neutral', fill: 'dashed' })).toBe('size-[75%]');
    expect(size({ intent: 'neutral', fill: 'dashed', shape: 'circle' })).toBe('size-[69%]');
    expect(size({ intent: 'neutral', fill: 'dashed', shape: 'diamond' })).toBe('size-[56%]');
  });

  it('keeps its colors in forced colors and hides from screen readers', () => {
    const { box, mark } = draw({ intent: 'success', fill: 'hollow' });
    expect(box.getAttribute('aria-hidden')).toBe('true');
    expect(mark.classList.contains('forced-color-adjust-none')).toBe(true);
  });

  it('reads a missing fill and shape as solid square', () => {
    const { mark } = draw({ intent: 'success' });
    for (const c of nodeGridStateClass({ intent: 'success' }).split(' ')) {
      expect(mark.classList.contains(c), c).toBe(true);
    }
    expect(mark.classList.contains('rounded-[3px]')).toBe(true);
    expect(mark.classList.contains('rotate-45')).toBe(false);
  });

  it('takes the size of the caller', () => {
    const { box } = draw({ intent: 'success' });
    expect(box.classList.contains('size-3')).toBe(true);
    const { container } = render(<StateMark look={{ intent: 'success' }} className="size-5" />);
    const big = container.firstElementChild as HTMLElement;
    expect(big.classList.contains('size-5')).toBe(true);
    expect(big.classList.contains('size-3')).toBe(false);
  });
});
