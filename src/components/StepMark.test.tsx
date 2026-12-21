import { Badge, type BadgeProps } from '@sckyzo/cosmos-react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepMark, type StepMarkTone } from './StepMark';

const draw = (props: Parameters<typeof StepMark>[0]) =>
  render(<StepMark {...props} />).container.firstElementChild as HTMLElement;

const classesOf = (el: Element) => new Set(el.className.split(/\s+/).filter(Boolean));

/**
 * The classes Cosmos's Badge draws `intent` with, by no color's name: those of that intent that
 * the neutral Badge of the same appearance lacks.
 */
function intentLook(intent: BadgeProps['intent'], appearance?: BadgeProps['appearance']) {
  const look = (i: BadgeProps['intent']) => {
    const { container, unmount } = render(
      <Badge intent={i} appearance={appearance}>
        Look
      </Badge>
    );
    const classes = classesOf(container.firstElementChild!);
    unmount();
    return classes;
  };
  const neutral = look('neutral');
  return [...look(intent)].filter((c) => !neutral.has(c));
}
const textOnly = (classes: string[]) => classes.filter((c) => /^(dark:)?text-/.test(c));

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

  it("takes Cosmos's Badge colors: done success, next the solid accent, a failure danger's text", () => {
    const success = intentLook('success');
    const brand = intentLook('brand', 'solid');
    const danger = textOnly(intentLook('danger'));
    // Each look is a real one: an empty list would make every check below pass.
    for (const look of [success, brand, danger]) expect(look.length).toBeGreaterThan(0);
    expect(draw({ tone: 'done', children: 1 })).toHaveClass(...success);
    expect(draw({ tone: 'next', children: 1 })).toHaveClass(...brand);
    expect(draw({ tone: 'failed', children: 1 })).toHaveClass(...danger);
    // A step to come takes none of them.
    const todo = classesOf(draw({ tone: 'todo', children: 1 }));
    expect([...success, ...brand, ...danger].filter((c) => todo.has(c))).toEqual([]);
  });
});
