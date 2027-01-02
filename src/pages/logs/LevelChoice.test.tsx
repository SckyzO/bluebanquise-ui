import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LOG_LEVELS, type LogCounts } from '../../data/logLevels';
import type { PolledAnswer } from '../../data/usePolledQuery';
import { LevelChoice } from './LevelChoice';

const answer = (value: LogCounts | null, error: string | null = null): PolledAnswer<LogCounts> => ({
  value,
  error,
  start: null,
  end: null,
  since: null,
});
const show = (counts?: PolledAnswer<LogCounts>) =>
  render(<LevelChoice levels={new Set(['error'])} counts={counts} onChange={() => {}} />);
const buttons = () => screen.getAllByRole('button').map((b) => b.textContent);
const names = (...said: string[]) => {
  for (const name of said) expect(screen.getByRole('button', { name })).toBeInTheDocument();
};

describe('the counts in the level buttons', () => {
  it('say how many lines each level has, on or off, rounded down from 10 000', () => {
    show(answer({ error: 1, warning: 12_999, info: 1_290_000 }));
    names('error, 1 line', 'warning, 12\u00a0999 lines', 'info, 1\u00a0290\u00a0000 lines');
    expect(screen.getByText('1')).toBeInTheDocument();
    expect(screen.getByText('12k')).toBeInTheDocument();
    expect(screen.getByText('1.2M')).toBeInTheDocument();
  });

  it('are whole up to 9 999, and zero is a number', () => {
    show(answer({ error: 0, warning: 9_999, info: 10_000 }));
    names('error, 0 lines');
    expect(screen.getByText('0')).toBeInTheDocument();
    expect(screen.getByText(/^9\s999$/)).toBeInTheDocument();
    expect(screen.getByText('10k')).toBeInTheDocument();
  });

  it('say that Loki counts', () => {
    show(answer(null));
    names(...LOG_LEVELS.map((level) => `${level}, counting`));
    expect(screen.getAllByText('…')).toHaveLength(3);
  });

  it.each([
    ['Loki does not answer', answer(null, 'Loki does not answer.')],
    ['Loki answers no more', answer({ error: 1, warning: 1, info: 1 }, 'Loki does not answer.')],
    ['nothing is counted', undefined],
  ])('are not there when %s', (_, counts) => {
    show(counts);
    expect(buttons()).toEqual([...LOG_LEVELS]);
  });
});
