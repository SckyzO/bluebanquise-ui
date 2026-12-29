import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { PreferencesContext, type PreferencesContextValue } from '../../app/preferencesContext';
import { setWindowWidth } from '../../test-window';
import { nameWidth, useWindow } from './widths';

function Probe() {
  return <output>{JSON.stringify(useWindow())}</output>;
}

const seen = () =>
  JSON.parse(screen.getByRole('status').textContent) as ReturnType<typeof useWindow>;

const boxed = {
  appearance: { ...DEFAULT_APPEARANCE, container: 'boxed' },
} as PreferencesContextValue;

describe('useWindow', () => {
  it.each([
    [390, true, true, true, true, false, false],
    [639, true, true, true, true, false, false],
    [640, false, false, false, false, false, false],
    [1280, false, false, false, false, false, false],
    [1399, false, false, false, false, false, false],
    [1400, false, true, false, false, false, false],
    [1599, false, true, false, false, false, false],
    [1600, false, true, true, false, false, false],
    [1879, false, true, true, false, false, false],
    [1880, false, true, true, false, true, false],
    [1919, false, true, true, false, true, false],
    [1920, false, true, true, true, true, false],
    [2199, false, true, true, true, true, false],
    [2200, false, true, true, true, true, true],
  ])(
    'at %i px: phone %s, roomy %s, wide %s, widest %s, split %s, spacious %s',
    (px, phone, roomy, wide, widest, split, spacious) => {
      setWindowWidth(px);
      render(<Probe />);
      expect(seen()).toEqual({ phone, roomy, wide, widest, split, spacious });
    }
  );

  it.each([
    [
      2560,
      { phone: false, roomy: true, wide: false, widest: false, split: false, spacious: false },
    ],
    [390, { phone: true, roomy: true, wide: true, widest: true, split: false, spacious: false }],
  ])('counts the boxed container as 1440 px at most: %i px', (px, expected) => {
    setWindowWidth(px);
    render(
      <PreferencesContext value={boxed}>
        <Probe />
      </PreferencesContext>
    );
    expect(seen()).toEqual(expected);
  });

  it('draws again when the window changes', () => {
    setWindowWidth(1600);
    render(<Probe />);
    expect(seen().wide).toBe(true);
    act(() => setWindowWidth(1280));
    expect(seen()).toEqual({
      phone: false,
      roomy: false,
      wide: false,
      widest: false,
      split: false,
      spacious: false,
    });
  });

  // An A4 page in portrait.
  const PAPER = 794;

  it.each([
    [1920, { phone: false, roomy: true, wide: true, widest: true, split: true, spacious: false }],
    [1600, { phone: false, roomy: true, wide: true, widest: false, split: false, spacious: false }],
    [
      1440,
      { phone: false, roomy: true, wide: false, widest: false, split: false, spacious: false },
    ],
    [390, { phone: true, roomy: true, wide: true, widest: true, split: false, spacious: false }],
  ])('keeps the columns through a print, and no card on the paper, at %i px', (px, expected) => {
    setWindowWidth(px);
    render(<Probe />);
    expect(seen()).toEqual(expected);
    act(() => setWindowWidth(PAPER, 'print'));
    expect(seen()).toEqual({ ...expected, phone: false });
    act(() => setWindowWidth(px));
    expect(seen()).toEqual(expected);
  });

  it('keeps every column of a phone through a print in the boxed container too', () => {
    setWindowWidth(390);
    render(
      <PreferencesContext value={boxed}>
        <Probe />
      </PreferencesContext>
    );
    act(() => setWindowWidth(PAPER, 'print'));
    expect(seen()).toEqual({
      phone: false,
      roomy: true,
      wide: true,
      widest: true,
      split: false,
      spacious: false,
    });
  });

  it('keeps its answer when it draws again on paper', () => {
    setWindowWidth(1920);
    const { rerender } = render(<Probe key="before" />);
    act(() => setWindowWidth(PAPER, 'print'));
    rerender(<Probe key="new" />);
    expect(seen()).toEqual({
      phone: false,
      roomy: true,
      wide: true,
      widest: true,
      split: true,
      spacious: false,
    });
  });

  it('follows the window again after a print', () => {
    setWindowWidth(1920);
    render(<Probe />);
    act(() => setWindowWidth(PAPER, 'print'));
    act(() => setWindowWidth(1920));
    act(() => setWindowWidth(1440));
    expect(seen()).toEqual({
      phone: false,
      roomy: true,
      wide: false,
      widest: false,
      split: false,
      spacious: false,
    });
    act(() => setWindowWidth(390));
    expect(seen().phone).toBe(true);
  });

  it.each([
    // No width query changes when the first one closes: the paper gave the same answers.
    [
      1920,
      1280,
      { phone: false, roomy: false, wide: false, widest: false, split: false, spacious: false },
    ],
    [
      1280,
      1920,
      { phone: false, roomy: true, wide: true, widest: true, split: true, spacious: false },
    ],
    [
      1920,
      390,
      { phone: true, roomy: true, wide: true, widest: true, split: false, spacious: false },
    ],
  ])(
    'sees, once the print dialog closes, a window that went from %i to %i px under it',
    (before, after, expected) => {
      setWindowWidth(before);
      render(<Probe />);
      act(() => setWindowWidth(PAPER, 'print'));
      act(() => setWindowWidth(after));
      expect(seen()).toEqual(expected);
    }
  );

  it('reads the width of the paper when it never saw the screen', async () => {
    vi.resetModules();
    const fresh = await import('./widths');
    const First = () => <output>{JSON.stringify(fresh.useWindow())}</output>;
    setWindowWidth(PAPER, 'print');
    render(<First />);
    expect(seen()).toEqual({
      phone: false,
      roomy: false,
      wide: false,
      widest: false,
      split: false,
      spacious: false,
    });
  });
});

describe('the window of the tests', () => {
  it('answers widths in px and in rem, print, and nothing else', () => {
    setWindowWidth(640);
    const matches = (query: string) => window.matchMedia(query).matches;
    expect(matches('(min-width: 40rem)')).toBe(true);
    expect(matches('(min-width: 64rem)')).toBe(false);
    expect(matches('(max-width: 640px)')).toBe(true);
    expect(matches('(max-width: 639px)')).toBe(false);
    expect(matches('(prefers-color-scheme: dark)')).toBe(false);
    expect(matches('print')).toBe(false);
    setWindowWidth(794, 'print');
    expect(matches('print')).toBe(true);
    expect(matches('(min-width: 1600px)')).toBe(false);
    setWindowWidth(1600);
    expect(matches('print')).toBe(false);
  });

  it('tells a listener only when the answer to its query changes, until it is removed', () => {
    setWindowWidth(1920);
    const list = window.matchMedia('(min-width: 1600px)');
    const heard = vi.fn();
    list.addEventListener('change', heard);
    setWindowWidth(1700);
    expect(heard).not.toHaveBeenCalled();
    setWindowWidth(1280);
    expect(heard).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ matches: false }));
    list.removeEventListener('change', heard);
    setWindowWidth(1920);
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe('nameWidth', () => {
  it.each([
    [[], '6rem'],
    [['c001'], '6rem'],
    [['c001', 'x'.repeat(12), 'c002'], '8.3rem'],
    [['x'.repeat(19)], '11.975rem'],
    [['x'.repeat(40)], '12rem'],
  ])('of %j is %s', (names, width) => {
    expect(nameWidth(names)).toBe(width);
  });

  it('goes down to the width its table asks for', () => {
    expect(nameWidth(['c001'], 5)).toBe('5rem');
    expect(nameWidth(['login3'], 5)).toBe('5.15rem');
  });
});
