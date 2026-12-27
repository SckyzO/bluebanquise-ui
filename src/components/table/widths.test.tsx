import { act, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_APPEARANCE } from '../../app/appearance';
import { PreferencesContext, type PreferencesContextValue } from '../../app/preferencesContext';
import { setWindowWidth } from '../../test-window';
import { useWindow } from './widths';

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
    [390, true, true, true],
    [639, true, true, true],
    [640, false, false, false],
    [1280, false, false, false],
    [1399, false, false, false],
    [1400, false, true, false],
    [1599, false, true, false],
    [1600, false, true, true],
  ])('at %i px: phone %s, roomy %s, wide %s', (px, phone, roomy, wide) => {
    setWindowWidth(px);
    render(<Probe />);
    expect(seen()).toEqual({ phone, roomy, wide });
  });

  it.each([
    [2560, { phone: false, roomy: true, wide: false }],
    [390, { phone: true, roomy: true, wide: true }],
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
    expect(seen()).toEqual({ phone: false, roomy: false, wide: false });
  });
});

describe('the window of the tests', () => {
  it('answers widths in px and in rem, and nothing else', () => {
    setWindowWidth(640);
    const matches = (query: string) => window.matchMedia(query).matches;
    expect(matches('(min-width: 40rem)')).toBe(true);
    expect(matches('(min-width: 64rem)')).toBe(false);
    expect(matches('(max-width: 640px)')).toBe(true);
    expect(matches('(max-width: 639px)')).toBe(false);
    expect(matches('(prefers-color-scheme: dark)')).toBe(false);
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
