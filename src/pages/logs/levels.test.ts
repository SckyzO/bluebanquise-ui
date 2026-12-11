import { describe, expect, it } from 'vitest';
import { toViewerLevel } from './levels';

describe('toViewerLevel', () => {
  it.each([
    ['warning', 'warn'],
    ['WARNING', 'warn'],
    ['warn', 'warn'],
    ['error', 'error'],
    ['err', 'error'],
    ['info', 'info'],
    ['notice', 'info'],
    ['debug', 'debug'],
    ['trace', 'trace'],
    ['crit', 'fatal'],
    ['emerg', 'fatal'],
    ['panic', 'fatal'],
  ])('maps the Loki level %s to %s', (loki, viewer) => {
    expect(toViewerLevel(loki)).toBe(viewer);
  });

  it('keeps a line with no level or an unknown one as unknown', () => {
    expect(toViewerLevel(null)).toBe('unknown');
    expect(toViewerLevel('verbose')).toBe('unknown');
  });
});
