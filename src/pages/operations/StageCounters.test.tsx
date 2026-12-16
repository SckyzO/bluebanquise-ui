import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { StageCounters } from './StageCounters';
import type { Stages } from './stages';

const COUNTERS: Stages['counters'] = {
  detected: { label: 'Detected', count: 5, line: '5 nodes, oldest 3 h (svc4)' },
  taken: { label: 'Taken', count: 3, line: '1 without news for 2 h' },
  maintenance: { label: 'In maintenance', count: 2, line: '3 nodes, 2 ready to finish' },
  back: { label: 'Back today', count: 2, line: 'median 2 h 06 out of production' },
};

describe('StageCounters', () => {
  it('four stages with their counts and lines', () => {
    render(<StageCounters counters={COUNTERS} stage={null} onStage={() => {}} />);
    const stages = screen.getAllByRole('radio');
    expect(stages.map((s) => s.textContent)).toEqual([
      'Detected55 nodes, oldest 3 h (svc4)',
      'Taken31 without news for 2 h',
      'In maintenance23 nodes, 2 ready to finish',
      'Back today2median 2 h 06 out of production',
    ]);
    // Nothing is picked, and nothing asks to show every stage.
    expect(stages.every((s) => s.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show all stages' })).not.toBeInTheDocument();
    // Each card has its dot, the stage's color: red, amber, blue, green.
    expect(
      stages.map((s) => s.querySelector('[aria-hidden="true"]')?.className.match(/bg-\w+-500/)?.[0])
    ).toEqual(['bg-red-500', 'bg-amber-500', 'bg-blue-500', 'bg-green-500']);
  });

  it('a pick calls onStage, and Show all stages clears it', () => {
    const onStage = vi.fn();
    const { rerender } = render(
      <StageCounters counters={COUNTERS} stage={null} onStage={onStage} />
    );
    fireEvent.click(screen.getByRole('radio', { name: /^Taken/ }));
    expect(onStage).toHaveBeenLastCalledWith('taken');

    rerender(<StageCounters counters={COUNTERS} stage="taken" onStage={onStage} />);
    expect(screen.getByRole('radio', { name: /^Taken/ })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Show all stages' }));
    expect(onStage).toHaveBeenLastCalledWith(null);

    rerender(<StageCounters counters={COUNTERS} stage={null} onStage={onStage} />);
    expect(
      screen.getAllByRole('radio').some((s) => s.getAttribute('aria-checked') === 'true')
    ).toBe(false);
    expect(screen.queryByRole('button', { name: 'Show all stages' })).not.toBeInTheDocument();
  });
});
