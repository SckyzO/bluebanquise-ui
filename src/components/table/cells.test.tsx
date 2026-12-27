import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Cut, Duration, Nothing } from './cells';

describe('Nothing', () => {
  it('hides its dash from a screen reader, and gives it the word', () => {
    render(<Nothing word="not a Slurm node" />);
    expect(screen.getByText('—')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByText('not a Slurm node')).toHaveClass('sr-only');
  });
});

describe('Cut', () => {
  it('keeps a text on one line, whole in its title', () => {
    render(<Cut text="Slurm: drained, IB link flapping" />);
    const cut = screen.getByText('Slurm: drained, IB link flapping');
    expect(cut).toHaveClass('truncate');
    expect(cut).toHaveAttribute('title', 'Slurm: drained, IB link flapping');
  });
});

describe('Duration', () => {
  it('writes a duration as the app does', () => {
    const { container } = render(<Duration ms={(2 * 60 + 12) * 60_000} />);
    expect(container).toHaveTextContent(/^2 h 12$/);
  });

  it('writes no time at all as a duration too', () => {
    const { container } = render(<Duration ms={0} />);
    expect(container).toHaveTextContent(/^<1 min$/);
  });

  it('says when nobody knows it', () => {
    render(<Duration ms={null} />);
    expect(screen.getByText('unknown')).toHaveClass('sr-only');
    expect(screen.getByText('—')).toBeInTheDocument();
  });
});
