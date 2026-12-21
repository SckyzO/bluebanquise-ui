import { Badge, type BadgeProps } from '@sckyzo/cosmos-react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepMark, type StepMarkTone } from './StepMark';

const draw = (props: Parameters<typeof StepMark>[0]) =>
  render(<StepMark {...props} />).container.firstElementChild as HTMLElement;

const classesOf = (el: Element) => new Set(el.className.split(/\s+/).filter(Boolean));

const INTENTS: BadgeProps['intent'][] = [
  'neutral',
  'brand',
  'success',
  'warning',
  'danger',
  'info',
];

/**
 * The classes Cosmos's Badge draws `intent` with, by no color's name: those of that intent that
 * not every intent of the same appearance shares, which leaves out the layout.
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
  const all = INTENTS.map(look);
  return [...look(intent)].filter((c) => !all.every((classes) => classes.has(c)));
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
    const looks: Record<StepMarkTone, string[]> = {
      done: intentLook('success'),
      next: intentLook('brand', 'solid'),
      failed: textOnly(intentLook('danger')),
      todo: [],
    };
    // Each look is a real one: an empty list would make every check below pass. The solid accent
    // keeps its white text, which the solid success and warning do not share.
    expect(looks.done.length).toBeGreaterThan(0);
    expect(looks.next.length).toBeGreaterThan(1);
    expect(looks.failed.length).toBeGreaterThan(0);
    for (const tone of Object.keys(looks) as StepMarkTone[]) {
      const mark = draw({ tone, children: 1 });
      if (looks[tone].length > 0) expect(mark).toHaveClass(...looks[tone]);
      // And none of the other tones' looks: a step to come takes none at all.
      const others = (Object.keys(looks) as StepMarkTone[])
        .filter((other) => other !== tone)
        .flatMap((other) => looks[other]);
      expect(
        others.filter((c) => classesOf(mark).has(c)),
        tone
      ).toEqual([]);
    }
  });
});
