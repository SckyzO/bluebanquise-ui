import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepMark } from './StepMark';

const draw = (props: Parameters<typeof StepMark>[0]) =>
  render(<StepMark {...props} />).container.firstElementChild as HTMLElement;

describe('StepMark', () => {
  it('is a 24 px circle with its number, hidden from a screen reader by default', () => {
    const mark = draw({ tone: 'todo', children: 4 });
    expect(mark).toHaveTextContent('4');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveClass('size-6', 'rounded-full');
  });

  it('is an image named by its label when it has one', () => {
    draw({ tone: 'done', children: '✓', label: 'Done' });
    expect(screen.getByRole('img', { name: 'Done' })).not.toHaveAttribute('aria-hidden');
  });

  it('draws done green, the next step filled with the accent, a failure red, an idea dashed', () => {
    expect(draw({ tone: 'done', children: 1 }).className).toMatch(/green/);
    expect(draw({ tone: 'next', children: 1 })).toHaveClass('bg-brand-500', 'text-white');
    expect(draw({ tone: 'failed', children: 1 }).className).toMatch(/red/);
    expect(draw({ tone: 'idea', children: 1 })).toHaveClass('border-dashed');
    const todo = draw({ tone: 'todo', children: 1 }).className;
    expect(todo).not.toMatch(/green|red|brand/);
  });
});
