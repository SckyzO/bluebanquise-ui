import { describe, expect, it } from 'vitest';
import { logHeight } from './logHeight';

describe('logHeight', () => {
  it('leaves 1 rem under the lines for the sideways scrollbar', () => {
    expect(logHeight(1, 1)).toBe('3.375rem');
  });

  it('holds 4 lines at least', () => {
    expect(logHeight(0)).toBe('7.5rem');
    expect(logHeight(4)).toBe('7.5rem');
  });

  it('follows the lines between 4 and 16', () => {
    expect(logHeight(10)).toBe('15.75rem');
  });

  it('stops at 16 lines', () => {
    expect(logHeight(40)).toBe('24rem');
  });

  it('takes its floor as a parameter', () => {
    expect(logHeight(2, 1)).toBe('4.75rem');
    expect(logHeight(2)).toBe('7.5rem');
  });
});
