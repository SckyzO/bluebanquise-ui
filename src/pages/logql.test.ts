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
      '{job="systemd-journal", fn="fn_gpu", unit="slurmd"} |~ "(?i)job 12" | level=~"error|warning"'
    );
  });

  it('ignores the case of the text, as the filter of the page does', () => {
    expect(toLogQL({ contains: 'Error' })).toBe('{job="systemd-journal"} |~ "(?i)Error"');
  });

  it('escapes the text for the regex, then for the string', () => {
    expect(toLogQL({ contains: 'c[001].log (x)' })).toBe(
      '{job="systemd-journal"} |~ "(?i)c\\\\[001\\\\]\\\\.log \\\\(x\\\\)"'
    );
    expect(toLogQL({ contains: 'say "hi" \\o/' })).toBe(
      '{job="systemd-journal"} |~ "(?i)say \\"hi\\" \\\\\\\\o/"'
    );
  });

  it('gives a regex that finds the text it comes from, in any case', () => {
    for (const text of ['c[001].log', 'a+b?', '$HOME ^x', 'say "hi" \\o/', 'x{2}|y']) {
      const literal = /\|~ ("(?:[^"\\]|\\.)*")$/.exec(toLogQL({ contains: text }))![1]!;
      const pattern = (JSON.parse(literal) as string).replace(/^\(\?i\)/, '');
      expect(new RegExp(pattern, 'i').test(`>> ${text.toUpperCase()} <<`)).toBe(true);
      expect(new RegExp(pattern, 'i').test(text.slice(1))).toBe(false);
    }
  });

  it('adds no level filter for no level', () => {
    expect(toLogQL({ levels: [] })).toBe('{job="systemd-journal"}');
  });
});
