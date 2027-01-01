import { fireEvent, render, screen } from '@testing-library/react';
import { Siren } from 'lucide-react';
import type { ComponentProps } from 'react';
import { MemoryRouter, useLocation } from 'react-router';
import { describe, expect, it } from 'vitest';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { ChartTile } from './ChartTile';
import type { TilePart } from './tileParts';
import type { TileShape } from './tileRows';

const PARTS: TilePart[] = [
  { label: 'Critical', value: 5, tone: 'bad', shape: 'diamond' },
  { label: 'Warning', value: 3, tone: 'warn', shape: 'square' },
  { label: 'Info', value: 1, tone: 'free', shape: 'square' },
];
const WIDE: TileShape = {
  look: 'bars',
  narrow: false,
  small: false,
  legend: true,
  icon: true,
  beside: false,
};
const PHONE: TileShape = { ...WIDE, narrow: true, small: true, legend: false, icon: false };

function Where() {
  return <output>{useLocation().pathname}</output>;
}
const show = (over: Partial<ComponentProps<typeof ChartTile>> = {}) =>
  render(
    <MemoryRouter>
      <ChartTile
        label="Firing alerts"
        icon={Siren}
        value="9"
        sub="none silenced"
        href="/alerts"
        parts={PARTS}
        shape={WIDE}
        {...over}
      />
      <Where />
    </MemoryRouter>
  );
const arrow = () => screen.queryByRole('button');

describe('ChartTile', () => {
  it('opens its numbers with an arrow beside the link, where it has no legend', () => {
    show({ shape: PHONE });
    const button = screen.getByRole('button', { name: 'Numbers of Firing alerts' });
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button.closest('a')).toBeNull();
    expect(screen.queryByText('Critical')).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Critical')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('/');
    expect(screen.getByRole('status')).not.toHaveTextContent('/alerts');
    fireEvent.click(button);
    expect(screen.queryByText('Critical')).toBeNull();
  });

  it('is named by its arrow as it is asked to be', () => {
    show({ shape: PHONE, label: 'Issues', name: 'Issues, nobody on it' });
    expect(arrow()).toHaveAccessibleName('Numbers of Issues, nobody on it');
  });

  it('has no arrow with its legend, and none with nothing to open', () => {
    const { unmount } = show();
    expect(arrow()).toBeNull();
    unmount();
    const none = show({ shape: PHONE, parts: undefined });
    expect(arrow()).toBeNull();
    none.unmount();
    show({ shape: PHONE, parts: [] });
    expect(arrow()).toBeNull();
  });

  it('draws a bar for its parts alone', () => {
    const track = () => document.querySelector('[data-track]');
    const { unmount } = show({ parts: [] });
    expect(track()).toBeEmptyDOMElement();
    unmount();
    show({ parts: undefined });
    expect(track()).toBeNull();
  });

  it.each([WIDE, PHONE])('is read once, in words: %j', (shape) => {
    show({ shape });
    const name = /^Firing alerts\s?9\s?none silenced\s?Critical 5, Warning 3, Info 1$/;
    expect(screen.getByRole('link')).toHaveAccessibleName(name);
    if (arrow() === null) return;
    fireEvent.click(arrow()!);
    expect(screen.getByRole('link')).toHaveAccessibleName(name);
  });

  it.each<[string, Partial<TileShape>, string]>([
    ['under the sentence of a large ring', { look: 'rings', beside: true }, 'grid'],
    ['beside a ring under the number', { look: 'rings' }, 'flex-col'],
    ['beside a compact ring', { look: 'rings-compact', beside: true }, 'flex-col'],
    ['under a compact bar', { look: 'bars-compact', beside: true }, 'flex-wrap'],
  ])('has its words once, %s', (_, shape, layout) => {
    show({ shape: { ...WIDE, ...shape } });
    const legends = document.querySelectorAll('[data-legend]');
    expect(legends).toHaveLength(1);
    expect(legends[0]).toHaveClass(layout);
    expect(document.querySelector('svg[data-track]') !== null).toBe(shape.look !== 'bars-compact');
    expect(screen.getByRole('link')).toHaveAccessibleName(
      /^Firing alerts\s?9\s?none silenced\s?Critical 5, Warning 3, Info 1$/
    );
  });

  it('opens the words of a ring too', () => {
    show({ shape: { ...PHONE, look: 'rings-compact' } });
    expect(screen.queryByText('Critical')).toBeNull();
    fireEvent.click(arrow()!);
    expect(screen.getByText('Critical')).toBeInTheDocument();
  });

  it('has an icon and a large number, or neither', () => {
    const { container, unmount } = show();
    expect(container.querySelector('a svg')).not.toBeNull();
    expect(container.innerHTML).not.toContain('text-2xl');
    unmount();
    const phone = show({ shape: PHONE });
    expect(phone.container.querySelector('a svg')).toBeNull();
    expect(phone.container.innerHTML).toContain('text-2xl');
  });

  it('has the shape of its state beside its name, or its number where the name has no room', () => {
    const config = {
      ...DEFAULT_CONFIG,
      nodeMapStyle: { preset: 'contrast' as const, states: {} },
    };
    const isInNumber = (shape: TileShape, parts = PARTS) => {
      const { container, unmount } = render(
        <ConfigContext value={{ config, warning: null }}>
          <MemoryRouter>
            <ChartTile
              label="Firing alerts"
              icon={Siren}
              value="9"
              sub="none silenced"
              state="danger"
              parts={parts}
              shape={shape}
            />
          </MemoryRouter>
        </ConfigContext>
      );
      const marks = container.querySelectorAll('[data-state-shape]');
      expect(marks).toHaveLength(1);
      const isIn = marks[0]!.closest('.text-3xl') !== null;
      unmount();
      return isIn;
    };
    expect(isInNumber(WIDE)).toBe(false);
    expect(isInNumber(PHONE)).toBe(false);
    expect(isInNumber({ ...WIDE, narrow: true, small: true, icon: false })).toBe(true);
    // With no part there is no arrow, in a tile with no legend either.
    expect(isInNumber(PHONE, [])).toBe(true);
  });

  it('holds nothing that a link may not', () => {
    const { container } = show();
    expect(container.querySelectorAll('a :is(div, p, ul, li, button, a)')).toHaveLength(0);
  });
});
