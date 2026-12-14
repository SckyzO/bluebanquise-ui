import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useUrlDraft } from './useUrlDraft';

function setup(initial = '') {
  const write = vi.fn();
  const view = renderHook(({ url }) => useUrlDraft(url, write), { initialProps: { url: initial } });
  return { write, view, draft: () => view.result.current[0] };
}

describe('useUrlDraft', () => {
  it('starts on the URL value', () => {
    expect(setup('x').draft()).toBe('x');
  });

  it('shows at once what is typed, and writes it through', () => {
    const { write, view, draft } = setup();
    act(() => view.result.current[1]('abc'));
    expect(draft()).toBe('abc');
    expect(write).toHaveBeenLastCalledWith('abc');
  });

  it('shows the new URL value after an outside navigation', () => {
    const { view, draft } = setup('one');
    view.rerender({ url: 'other' });
    expect(draft()).toBe('other');
  });

  it('is not overwritten by a stale URL value while the typing goes on', () => {
    const { view, draft } = setup();
    act(() => view.result.current[1]('ab'));
    act(() => view.result.current[1]('abc'));
    // The URL catches up one key behind, then reaches the draft.
    view.rerender({ url: 'ab' });
    expect(draft()).toBe('abc');
    view.rerender({ url: 'abc' });
    expect(draft()).toBe('abc');
    // After that, a URL value nobody typed comes from outside.
    view.rerender({ url: 'back' });
    expect(draft()).toBe('back');
  });
});
