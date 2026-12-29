import { describe, expect, it } from 'vitest';
import { factText, groupTexts, knownFacts, required, type InventoryFact } from './inventoryFacts';
import type { Host } from './model';

const host = (name: string, over: Partial<Host> = {}): Host => ({
  name,
  group: 'fn_compute',
  rack: null,
  rackGroup: null,
  island: null,
  hw: null,
  os: null,
  packs: {},
  fed: 'ok',
  hiddenError: false,
  latched: false,
  failed: [],
  notChecked: [],
  noneChecked: false,
  neverProbed: false,
  power: 'on',
  slurm: null,
  draining: false,
  notResponding: false,
  slurmReason: '',
  slurmReasonAt: null,
  partitions: [],
  ...over,
});
const facts = (...known: InventoryFact[]) => new Set(known);

describe('knownFacts', () => {
  it('is empty when no host has a fact, or there is no host', () => {
    expect(knownFacts([])).toEqual(facts());
    expect(knownFacts([host('c001'), host('c002')])).toEqual(facts());
  });

  it('has the facts at least one host has', () => {
    expect(knownFacts([host('c001'), host('c002', { rack: 'r01' }), host('c003')])).toEqual(
      facts('rack')
    );
    expect(knownFacts([host('c001', { hw: 'hw_a' }), host('c002', { os: 'os_b' })])).toEqual(
      facts('hw', 'os')
    );
  });

  it('has the three when every host has them', () => {
    const all = { rack: 'r01', hw: 'hw_a', os: 'os_b' };
    expect(knownFacts([host('c001', all), host('c002', all)])).toEqual(facts('rack', 'hw', 'os'));
  });
});

describe('factText', () => {
  it('gives the fact, "Unknown" when only other hosts have it, and null when none has', () => {
    expect(factText(host('c001', { rack: 'r01' }), 'rack', facts('rack'))).toBe('r01');
    expect(factText(host('c001'), 'rack', facts('rack', 'hw'))).toBe('Unknown');
    expect(factText(host('c001'), 'os', facts('rack', 'hw'))).toBeNull();
  });
});

describe('groupTexts', () => {
  it('lists the function, hardware and OS groups', () => {
    const h = host('c001', { hw: 'hw_a', os: 'os_b' });
    expect(groupTexts(h, facts('hw', 'os'))).toEqual(['fn_compute', 'hw_a', 'os_b']);
  });

  it('says which group is unknown when other hosts have one, and nothing when none has', () => {
    expect(groupTexts(host('c001', { hw: 'hw_a' }), facts('hw', 'os'))).toEqual([
      'fn_compute',
      'hw_a',
      'Unknown OS',
    ]);
    expect(groupTexts(host('c001'), facts('hw'))).toEqual(['fn_compute', 'Unknown hardware']);
    expect(groupTexts(host('c001'), facts())).toEqual(['fn_compute']);
  });
});

describe('required', () => {
  it('gives the value, or throws with what is missing', () => {
    expect(required('r01', 'the rack of c001')).toBe('r01');
    expect(() => required(null, 'the rack of c001')).toThrow(/the rack of c001/);
  });
});
