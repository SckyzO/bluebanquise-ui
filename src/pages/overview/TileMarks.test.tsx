import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { TileMarks } from './TileMarks';
import { markSize } from './tileRows';

it.each([
  [40, false, 11],
  [200, false, 4],
  [40, true, 7],
  [200, true, 3],
])('draws %i marks, narrow %s, of %i px', (count, narrow, size) => {
  expect(markSize(count, narrow)).toBe(size);
});

it('names the host under the pointer', () => {
  render(
    <TileMarks
      narrow={false}
      groups={[
        { group: 'fn_login', marks: [{ title: 'login1, OK', tone: 'good', shape: 'square' }] },
        { group: 'fn_storage', marks: [{ title: 'io07, error', tone: 'bad', shape: 'diamond' }] },
      ]}
    />
  );
  expect(screen.getByTitle('io07, error')).toHaveStyle({ width: '11px', height: '11px' });
});
