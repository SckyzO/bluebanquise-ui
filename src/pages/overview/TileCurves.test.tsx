import { render } from '@testing-library/react';
import { expect, it } from 'vitest';
import { ConfigContext, DEFAULT_CONFIG } from '../../config';
import { TileCurves } from './TileCurves';

const MIN = 60_000;
/** The lines, without the surfaces under them. */
const lines = (container: HTMLElement) =>
  [...container.querySelectorAll('path[fill="none"]')].map((path) => path.getAttribute('d'));

it('draws the curves on one scale from zero, over the whole time', () => {
  const { container } = render(
    <TileCurves
      lines={[
        {
          tone: 'good',
          points: [
            { t: 0, v: 100 },
            { t: 10 * MIN, v: 50 },
          ],
        },
        {
          tone: 'quiet',
          points: [
            { t: 5 * MIN, v: 0 },
            { t: 10 * MIN, v: 0 },
          ],
        },
      ]}
      start={0}
      end={10 * MIN}
    />
  );
  expect(lines(container)).toEqual(['M0.0 3.0L1000.0 21.5', 'M500.0 40.0L1000.0 40.0']);
});

it('stays empty where there is no point', () => {
  const { container } = render(
    <TileCurves
      lines={[
        {
          tone: 'good',
          points: [
            { t: 60 * MIN, v: 1 },
            { t: 64 * MIN, v: 1 },
            { t: 90 * MIN, v: 1 },
            { t: 94 * MIN, v: 1 },
          ],
        },
      ]}
      start={0}
      end={100 * MIN}
    />
  );
  expect(lines(container)).toEqual(['M600.0 3.0L640.0 3.0', 'M900.0 3.0L940.0 3.0']);
});

it('takes the colors of the style of the node map', () => {
  const config = { ...DEFAULT_CONFIG, nodeMapStyle: { preset: 'colorblind' as const, states: {} } };
  const points = [
    { t: 0, v: 1 },
    { t: 60_000, v: 2 },
  ];
  const { container } = render(
    <ConfigContext value={{ config, warning: null }}>
      <TileCurves lines={[{ tone: 'good', points }]} start={0} end={60_000} />
    </ConfigContext>
  );
  expect(container.innerHTML).toContain('--color-blue-500');
  expect(container.innerHTML).not.toContain('--color-green-');
});
