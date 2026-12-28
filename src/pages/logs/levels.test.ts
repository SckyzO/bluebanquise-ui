import { describe, expect, it } from 'vitest';
import { toViewerLevel } from './levels';

describe('toViewerLevel', () => {
  it.each([
    ['error', 'error'],
    ['warning', 'warn'],
    ['info', 'info'],
    [null, 'unknown'],
  ] as const)('draws the level %s as %s', (level, viewer) => {
    expect(toViewerLevel(level)).toBe(viewer);
  });
});
