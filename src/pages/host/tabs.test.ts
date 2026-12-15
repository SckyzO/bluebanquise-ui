import { describe, expect, it } from 'vitest';
import { hostTabOf, withTab } from './tabs';

describe('the host tabs', () => {
  it('reads an unknown or missing tab as the Overview', () => {
    expect(hostTabOf(null)).toBe('overview');
    expect(hostTabOf('nope')).toBe('overview');
    expect(hostTabOf('probes')).toBe('probes');
  });

  it('withTab keeps range and drops tab for the Overview', () => {
    const params = new URLSearchParams('range=6h');
    expect(withTab(params, 'logs').toString()).toBe('range=6h&tab=logs');
    expect(withTab(new URLSearchParams('range=6h&tab=logs'), 'overview').toString()).toBe(
      'range=6h'
    );
    expect(params.toString()).toBe('range=6h');
  });
});
