import { describe, expect, it } from 'vitest';
import { KIND_LABELS, KIND_SWATCHES } from './groupKinds';

describe('the kinds of inventory group', () => {
  it('names each kind and gives each a colour of its own', () => {
    expect(KIND_LABELS).toEqual({
      function: 'Function',
      hardware: 'Hardware',
      os: 'OS',
      custom: 'Custom',
    });
    expect(Object.keys(KIND_SWATCHES)).toEqual(Object.keys(KIND_LABELS));
    expect(new Set(Object.values(KIND_SWATCHES)).size).toBe(4);
  });
});
