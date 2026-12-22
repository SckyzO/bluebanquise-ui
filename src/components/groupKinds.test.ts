import { expect, it } from 'vitest';
import { KIND_SWATCHES } from './groupKinds';

it('gives each kind of inventory group a colour of its own', () => {
  const colours = Object.values(KIND_SWATCHES);
  expect(new Set(colours).size).toBe(colours.length);
});
