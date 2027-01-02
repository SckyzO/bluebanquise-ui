import { describe, expect, it } from 'vitest';
import { linesHeight } from './useLinesHeight';

describe('the height of the lines', () => {
  it('ends the page with the screen', () => {
    // 400 px of page beside the lines, and one px kept for a screen that is not a whole number.
    expect(linesHeight({ screen: 1000, page: 720, panel: 500, box: 320 })).toBe(599);
  });

  it('does not depend on the height they have', () => {
    const at = (box: number) =>
      linesHeight({ screen: 1000, page: 400 + box, panel: 180 + box, box });
    expect(at(599)).toBe(at(320));
  });

  it('makes the panel one screen tall when less than 320 px would be left', () => {
    // 281 px would be left: the panel has 180 px beside the lines, and 24 px over and under it.
    expect(linesHeight({ screen: 1000, page: 1038, panel: 500, box: 320 })).toBe(772);
  });

  it('keeps 200 px on a screen too low for the panel', () => {
    expect(linesHeight({ screen: 320, page: 1038, panel: 500, box: 320 })).toBe(200);
  });
});
