import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepMark, type StepMarkTone } from './StepMark';

const draw = (props: Parameters<typeof StepMark>[0]) =>
  render(<StepMark {...props} />).container.firstElementChild as HTMLElement;

describe('StepMark', () => {
  it('is a 24 px circle with its number, hidden from a screen reader by default', () => {
    const mark = draw({ tone: 'todo', children: 4 });
    expect(mark).toHaveTextContent('4');
    expect(mark).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveClass('size-6', 'rounded-full');
  });

  it('names its tone, and draws each of the four tones its own way', () => {
    const tones: StepMarkTone[] = ['done', 'next', 'failed', 'todo'];
    const marks = tones.map((tone) => draw({ tone, children: 1 }));
    expect(marks.map((mark) => mark.dataset.tone)).toEqual(tones);
    expect(new Set(marks.map((mark) => mark.className)).size).toBe(tones.length);
  });
});
