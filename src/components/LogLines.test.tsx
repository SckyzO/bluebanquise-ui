import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LogLines } from './LogLines';

const LINES = [
  { id: 'a', time: 1_000, message: 'first' },
  { id: 'b', time: 2_000, message: 'second' },
];
const messages = () => screen.getAllByText(/^(first|second)$/).map((el) => el.textContent);

describe('the lines of a log', () => {
  it('follow their newest line, in a window of their own', () => {
    render(<LogLines phone={false} aria-label="Lines" lines={LINES} />);
    expect(messages()).toEqual(['first', 'second']);
    expect(screen.getByRole('log').parentElement).toHaveStyle({ height: '320px' });
  });

  it('are in the page on a phone, whole, the newest first', () => {
    render(<LogLines phone aria-label="Lines" lines={LINES} />);
    expect(messages()).toEqual(['second', 'first']);
    expect(screen.getByRole('log').parentElement).toHaveStyle({ height: 'auto' });
    expect(screen.getByText('first')).toHaveClass('whitespace-pre-wrap');
  });

  it('leave nothing of Enter to what a line opens, and the other keys as they are', () => {
    const onLineClick = vi.fn();
    render(<LogLines phone={false} aria-label="Lines" lines={LINES} onLineClick={onLineClick} />);
    const line = screen.getByRole('button', { name: /first/ });
    // `fireEvent` says false when the default of the event is prevented.
    expect(fireEvent.keyDown(line, { key: 'Enter' })).toBe(false);
    expect(onLineClick).toHaveBeenCalledTimes(1);
    expect(fireEvent.keyDown(line, { key: 'Tab' })).toBe(true);
  });

  it('leave its Enter to "Jump to latest"', () => {
    render(
      <LogLines
        phone={false}
        aria-label="Lines"
        lines={LINES}
        follow={false}
        onLineClick={() => {}}
      />
    );
    const jump = screen.getByRole('button', { name: 'Jump to latest' });
    expect(fireEvent.keyDown(jump, { key: 'Enter' })).toBe(true);
  });
});
