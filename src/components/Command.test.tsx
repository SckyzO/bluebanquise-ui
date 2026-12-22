import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Command } from './Command';

const shown = (command: string) => screen.getAllByText(command)[0].closest('[tabindex]')!;

describe('Command', () => {
  it('takes the keyboard focus and is described by its full text', () => {
    render(<Command command="/bin/new --all" lost={false} />);
    const command = shown('/bin/new --all');
    expect(command).toHaveAttribute('tabindex', '0');
    const tooltip = document.getElementById(command.getAttribute('aria-describedby')!);
    expect(tooltip).toHaveTextContent('/bin/new --all');
    expect(command).not.toHaveClass('line-through');
  });

  it('is struck through when it lost', () => {
    render(<Command command="/bin/old" lost />);
    expect(shown('/bin/old')).toHaveClass('line-through');
  });
});
