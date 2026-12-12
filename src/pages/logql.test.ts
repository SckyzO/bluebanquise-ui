import { describe, expect, it } from 'vitest';
import { toLogQL } from './logql';

describe('toLogQL', () => {
  it('selects the journal stream alone when nothing is filtered', () => {
    expect(toLogQL({})).toBe('{job="systemd-journal"}');
  });

  it('matches a host name as a prefix, and filters on the levels', () => {
    expect(toLogQL({ host: 'g04', levels: ['error'] })).toBe(
      '{job="systemd-journal", host=~"g04.*"} | level=~"error"'
    );
  });

  it('gives the expanded names of a node set, four at most then an ellipsis', () => {
    expect(toLogQL({ host: 'c[001-002]' })).toBe('{job="systemd-journal", host=~"c001|c002"}');
    expect(toLogQL({ host: 'c[001-006]' })).toBe(
      '{job="systemd-journal", host=~"c001|c002|c003|c004|…"}'
    );
  });

  it('falls back to the raw text for a node set that does not parse, without throwing', () => {
    expect(toLogQL({ host: 'c[001-' })).toBe('{job="systemd-journal", host=~"c[001-"}');
  });

  it('puts the group and the unit in the selector, the text and the levels after it', () => {
    expect(
      toLogQL({
        group: 'fn_gpu',
        unit: 'slurmd',
        contains: 'job 12',
        levels: ['error', 'warning'],
      })
    ).toBe(
      '{job="systemd-journal", fn="fn_gpu", unit="slurmd"} |= "job 12" | level=~"error|warning"'
    );
  });

  it('escapes quotes and backslashes of the text', () => {
    expect(toLogQL({ contains: 'say "hi" \\o/' })).toBe(
      '{job="systemd-journal"} |= "say \\"hi\\" \\\\o/"'
    );
  });

  it('adds no level filter for no level', () => {
    expect(toLogQL({ levels: [] })).toBe('{job="systemd-journal"}');
  });
});
