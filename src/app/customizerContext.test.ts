import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useCustomizer } from './customizerContext';

describe('useCustomizer', () => {
  it('throws when the Customize drawer is asked to open outside the Shell', () => {
    const { result } = renderHook(() => useCustomizer());
    expect(() => result.current.openCustomizer()).toThrow(/Shell/);
  });
});
