import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepProgress } from './StepProgress';

describe('StepProgress', () => {
  it('draws one segment per step, K of them filled, and says "K of T" to assistive tech', () => {
    render(<StepProgress done={2} total={6} />);
    const bar = screen.getByRole('progressbar', { name: 'Steps done' });
    expect(bar).toHaveAttribute('aria-valuemin', '0');
    expect(bar).toHaveAttribute('aria-valuemax', '6');
    expect(bar).toHaveAttribute('aria-valuenow', '2');
    expect(bar).toHaveAttribute('aria-valuetext', '2 of 6');
    const segments = [...bar.children];
    expect(segments).toHaveLength(6);
    expect(segments.map((s) => (s as HTMLElement).dataset.step)).toEqual([
      'done',
      'done',
      'left',
      'left',
      'left',
      'left',
    ]);
  });
});
