import { expect, it } from 'vitest';
import { fileSystemStates, fullText, spaceText } from '../data/storage';
import { fromStorageFree, fromStorageUsed } from '../data/normalize';
import { storageFreeVector, storageUsedMatrix } from './serialize/storage';
import { createWorld } from './world';

const NOW = Date.UTC(2026, 11, 11, 9);
// Making the 10,000 hosts of the large cluster takes seconds on a slow runner.
const MAKE_TIMEOUT = 20_000;
const read = (size: 'small' | 'medium' | 'large', end = NOW) => {
  const w = createWorld(NOW, undefined, size);
  return {
    states: fileSystemStates(fromStorageUsed(storageUsedMatrix(w, end), end)),
    free: fromStorageFree(storageFreeVector(w, end)),
  };
};

it('has four file systems, as the mockup draws them', () => {
  const { states, free } = read('medium');
  expect(
    states.map((s) => [
      s.mountpoint,
      s.percent,
      s.fullInMs === null ? null : fullText(s.fullInMs),
      spaceText(free.get(s.mountpoint)!),
    ])
  ).toEqual([
    ['/scratch', 91, 'full in about 9 days', '378 TB'],
    ['/archive', 74, 'full in about 5 months', '2.5 PB'],
    ['/home', 62, null, '182 TB'],
    ['/software', 38, null, '25 TB'],
  ]);
});

it(
  'has one on the small cluster and nine on the large one, never past full',
  { timeout: MAKE_TIMEOUT },
  () => {
    expect(read('small').states.map((s) => s.mountpoint)).toEqual(['/home']);
    expect(read('large').states).toHaveLength(9);
    const later = read('medium', NOW + 30 * 86_400_000).states[0]!;
    expect(later).toMatchObject({ mountpoint: '/scratch', percent: 99 });
  }
);
