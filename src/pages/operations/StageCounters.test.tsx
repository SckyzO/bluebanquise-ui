import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { NO_UPDATE_TONE } from './age';
import { StageCounters } from './StageCounters';
import type { Stages } from './stages';

const COUNTERS: Stages['counters'] = {
  detected: { label: 'Detected', count: 5, line: '5 nodes, oldest 3 h (svc4)', overdue: false },
  taken: { label: 'Assigned', count: 3, line: '1 without news for 2 h', overdue: true },
  maintenance: {
    label: 'In maintenance',
    count: 2,
    line: '3 nodes, 2 ready to finish',
    overdue: false,
  },
  back: { label: 'Back today', count: 2, line: 'median time out 2 h 06', overdue: false },
};

const stageButtons = () =>
  within(screen.getByRole('group', { name: 'Stages' })).getAllByRole('button');

describe('StageCounters', () => {
  it('four stages with their counts and lines', () => {
    render(<StageCounters counters={COUNTERS} stage={null} onStage={() => {}} />);
    const stages = stageButtons();
    expect(stages.map((s) => s.textContent)).toEqual([
      'Detected55 nodes, oldest 3 h (svc4)',
      'Assigned31 without news for 2 h',
      'In maintenance23 nodes, 2 ready to finish',
      'Back today2median time out 2 h 06',
    ]);
    // Nothing is picked, and nothing asks to show every stage.
    expect(stages.every((s) => s.getAttribute('aria-pressed') === 'false')).toBe(true);
    expect(screen.queryByRole('button', { name: 'Show all stages' })).not.toBeInTheDocument();
    // Each card has its dot, the stage's color: red, amber, blue, green.
    expect(
      stages.map((s) => s.querySelector('[aria-hidden="true"]')?.className.match(/bg-\w+-500/)?.[0])
    ).toEqual(['bg-red-500', 'bg-amber-500', 'bg-blue-500', 'bg-green-500']);
  });

  it("the Assigned line is amber while someone owes news, as the table's No update", () => {
    const { rerender } = render(
      <StageCounters counters={COUNTERS} stage={null} onStage={() => {}} />
    );
    const line = () => screen.getByText(/without news|^4 nodes$/);
    expect(line()).toHaveClass(NO_UPDATE_TONE);
    expect(screen.getByText('5 nodes, oldest 3 h (svc4)')).not.toHaveClass(NO_UPDATE_TONE);
    const quiet = { ...COUNTERS, taken: { ...COUNTERS.taken, line: '4 nodes', overdue: false } };
    rerender(<StageCounters counters={quiet} stage={null} onStage={() => {}} />);
    expect(line()).not.toHaveClass(NO_UPDATE_TONE);
  });

  it('a pick calls onStage; a second pick, or Show all stages, clears it', () => {
    const onStage = vi.fn();
    const { rerender } = render(
      <StageCounters counters={COUNTERS} stage={null} onStage={onStage} />
    );
    fireEvent.click(screen.getByRole('button', { name: /^Assigned/ }));
    expect(onStage).toHaveBeenLastCalledWith('taken');

    rerender(<StageCounters counters={COUNTERS} stage="taken" onStage={onStage} />);
    expect(screen.getByRole('button', { name: /^Assigned/ })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
    fireEvent.click(screen.getByRole('button', { name: /^Assigned/ }));
    expect(onStage).toHaveBeenLastCalledWith(null);

    onStage.mockClear();
    fireEvent.click(screen.getByRole('button', { name: 'Show all stages' }));
    expect(onStage).toHaveBeenLastCalledWith(null);

    rerender(<StageCounters counters={COUNTERS} stage={null} onStage={onStage} />);
    expect(stageButtons().some((s) => s.getAttribute('aria-pressed') === 'true')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Show all stages' })).not.toBeInTheDocument();
  });

  it('shows the stages it is given', () => {
    render(
      <StageCounters
        counters={COUNTERS}
        stages={['detected', 'maintenance']}
        stage={null}
        onStage={() => {}}
      />
    );
    expect(stageButtons().map((s) => s.textContent)).toEqual([
      'Detected55 nodes, oldest 3 h (svc4)',
      'In maintenance23 nodes, 2 ready to finish',
    ]);
  });

  it.each([
    ['is still to answer', null, 'No answer yet from Supervision.'],
    ['has gone quiet', 1, 'Supervision data is stale'],
  ])('gives no zero while a source %s, and the count of what it knows', (_, since, line) => {
    const read = { asOf: null, failure: null };
    const waiting = {
      detected: { read, source: 'Alertmanager', since },
      maintenance: { read, source: 'Supervision', since },
    };
    const none = { ...COUNTERS.maintenance, count: 0, line: '0 nodes' };
    render(
      <StageCounters
        counters={{ ...COUNTERS, maintenance: none }}
        stages={['detected', 'maintenance']}
        waiting={waiting}
        stage={null}
        onStage={() => {}}
      />
    );
    expect(stageButtons().map((s) => s.textContent)).toEqual([
      'Detected55 nodes, oldest 3 h (svc4)',
      `In maintenance—${line}`,
    ]);
  });
});
