import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ConsoleLine } from '../data/model';
import { setWindowWidth } from '../test-window';
import { Console } from './Console';

const line = (id: number, text: string): ConsoleLine => ({ id, text, tone: null });
const LINES = [
  line(1, 'Booting Linux'),
  line(2, 'eth0: link up'),
  line(3, 'login:'),
  line(4, 'ETH0: link down'),
  line(5, 'eth0 (bond): link up'),
];

const type = (text: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Find in the console' }), {
    target: { value: text },
  });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const where = () => screen.getByRole('status', { name: 'Lines found' }).textContent;
/** The line the viewer goes to, which Cosmos tells apart by its color alone. */
const CURRENT = '[data-index].bg-amber-500\\/10';
const log = () => screen.getByRole('log', { name: 'Console of c017' });

describe('the search of the console', () => {
  it('goes from one line that has the text to another, in capitals or not, and round', () => {
    render(<Console host="c017" lines={LINES} />);
    expect(screen.queryByRole('button', { name: 'Next' })).toBeNull();
    type('eth0');
    expect(where()).toBe('Line 1 of 3');
    press('Next');
    expect(where()).toBe('Line 2 of 3');
    press('Next');
    press('Next');
    expect(where()).toBe('Line 1 of 3');
    press('Previous');
    expect(where()).toBe('Line 3 of 3');
  });

  it('marks as many lines as it counts, and reads the text as it is', () => {
    render(<Console host="c017" lines={LINES} />);
    type('ETH0');
    expect(log().querySelectorAll('mark')).toHaveLength(3);
    type('(bond)');
    expect(where()).toBe('Line 1 of 1');
    expect(log().querySelectorAll('mark')).toHaveLength(1);
  });

  it('says that no line has the text', () => {
    render(<Console host="c017" lines={LINES} />);
    type('panic');
    expect(where()).toBe('No line');
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
  });

  it('stays on its line when the oldest lines leave and others come', () => {
    const view = render(<Console host="c017" lines={LINES} />);
    type('eth0');
    press('Next');
    view.rerender(<Console host="c017" lines={[...LINES.slice(2), line(6, 'eth0: link up')]} />);
    expect(where()).toBe('Line 1 of 3');
    press('Next');
    expect(where()).toBe('Line 2 of 3');
  });

  it('goes to no other line when its own has left', () => {
    const view = render(<Console host="c017" lines={LINES} />);
    type('eth0');
    expect(log().querySelectorAll('mark')).toHaveLength(3);
    view.rerender(<Console host="c017" lines={LINES.slice(2)} />);
    // Both stay marked, and the viewer is on neither: it would scroll to it.
    expect(where()).toBe('2 lines');
    expect(log().querySelectorAll('mark')).toHaveLength(2);
    expect(log().querySelectorAll(CURRENT)).toHaveLength(0);
    press('Previous');
    expect(where()).toBe('Line 2 of 2');
    expect(log().querySelectorAll('mark')).toHaveLength(2);
    expect(log().querySelectorAll(CURRENT)).toHaveLength(1);
  });

  it('goes back to the only line found, when the reader has scrolled away', () => {
    render(<Console host="c017" lines={LINES} />);
    type('login');
    const before = log();
    press('Next');
    // A new viewer, which goes to its line.
    expect(log()).not.toBe(before);
    expect(where()).toBe('Line 1 of 1');
  });
});

describe('the console on a phone', () => {
  it('has the last 50 lines in their order, and brings the line found into view', () => {
    setWindowWidth(390);
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function () {
      scrolled(this.textContent);
    };
    const lines = Array.from({ length: 60 }, (_, i) => line(i + 1, `boot step ${i + 1}.`));
    render(<Console host="c017" lines={lines} />);
    const steps = within(log()).getAllByText(/^boot step/);
    expect(steps).toHaveLength(50);
    expect(steps[0]).toHaveTextContent('boot step 11.');
    expect(screen.getByText(/^The last 50 lines of the console\./)).toBeInTheDocument();
    type('step 2');
    // The page stays where the text is typed.
    expect(where()).toBe('10 lines');
    press('Next');
    expect(where()).toBe('Line 1 of 10');
    press('Next');
    expect(scrolled.mock.calls).toEqual([['boot step 20.'], ['boot step 21.']]);
  });
});
