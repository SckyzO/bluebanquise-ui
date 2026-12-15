import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it } from 'vitest';
import type { NodeMapStyle } from '../components/nodeMapStyle';
import { ConfigContext, DEFAULT_CONFIG } from '../config';
import { DEFAULT_PREFERENCES } from './preferences';
import { PreferencesContext, type PreferencesContextValue } from './preferencesContext';
import { useNodeMapStyle } from './useNodeMapStyle';

const SITE: NodeMapStyle = { preset: 'colorblind', states: {} };
const PERSONAL: NodeMapStyle = { preset: 'shapes', states: {} };

const siteConfig = (nodeMapStyle: NodeMapStyle) => ({
  config: { ...DEFAULT_CONFIG, nodeMapStyle },
  warning: null,
});

function wrapper(site: NodeMapStyle, personal: NodeMapStyle | null) {
  const prefs = {
    preferences: { ...DEFAULT_PREFERENCES, nodeMapStyle: personal },
  } as PreferencesContextValue;
  return ({ children }: { children: ReactNode }) => (
    <ConfigContext value={siteConfig(site)}>
      <PreferencesContext value={prefs}>{children}</PreferencesContext>
    </ConfigContext>
  );
}

describe('useNodeMapStyle', () => {
  it('follows the site style when there is no personal one', () => {
    const { result } = renderHook(() => useNodeMapStyle(), { wrapper: wrapper(SITE, null) });
    expect(result.current.site).toBe(SITE);
    expect(result.current.personal).toBeNull();
    expect(result.current.style).toBe(SITE);
  });

  it("takes the personal style over the site's", () => {
    const { result } = renderHook(() => useNodeMapStyle(), { wrapper: wrapper(SITE, PERSONAL) });
    expect(result.current.site).toBe(SITE);
    expect(result.current.personal).toBe(PERSONAL);
    expect(result.current.style).toBe(PERSONAL);
  });

  it('follows a change of the contexts', () => {
    let current = SITE;
    const { result, rerender } = renderHook(() => useNodeMapStyle(), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <ConfigContext value={siteConfig(current)}>{children}</ConfigContext>
      ),
    });
    expect(result.current.style).toBe(SITE);
    const next: NodeMapStyle = { preset: 'contrast', states: {} };
    current = next;
    rerender();
    expect(result.current.style).toBe(next);
  });

  it('returns the same object while nothing changes', () => {
    const { result, rerender } = renderHook(() => useNodeMapStyle(), {
      wrapper: wrapper(SITE, PERSONAL),
    });
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
  });
});
