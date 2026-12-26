import { describe, expect, it } from 'vitest';
import { EVENT_LOOKS, kindLabel } from './eventLooks';

describe('eventLooks', () => {
  it('writes a kind in words', () => {
    expect(kindLabel('MaintenanceStart')).toBe('Maintenance Start');
    expect(kindLabel('Error')).toBe('Error');
    expect(kindLabel('Note')).toBe('Note');
    expect(kindLabel('AUDIT')).toBe('Audit line');
  });

  it('has a look for every kind', () => {
    expect(Object.keys(EVENT_LOOKS)).toHaveLength(9);
  });
});
