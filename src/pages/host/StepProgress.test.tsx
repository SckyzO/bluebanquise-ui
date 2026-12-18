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
    expect(segments.map((s) => s.className.includes('bg-green'))).toEqual([
      true,
      true,
      false,
      false,
      false,
      false,
    ]);
  });

  it('fills none at 0 and all when done', () => {
    const { rerender } = render(<StepProgress done={0} total={4} />);
    expect(
      [...screen.getByRole('progressbar').children].some((s) => s.className.includes('bg-green'))
    ).toBe(false);
    rerender(<StepProgress done={4} total={4} />);
    expect(
      [...screen.getByRole('progressbar').children].every((s) => s.className.includes('bg-green'))
    ).toBe(true);
  });
});
