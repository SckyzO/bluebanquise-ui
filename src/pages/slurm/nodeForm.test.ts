import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { parseNodeset } from '../../data/validate';
import { expand } from '../../data/nodeset';
import { acceptSlurmNode, toggleNode, toggleNodes } from './nodeForm';

const host = (name: string, slurm: Host['slurm']): Host => ({
  name,
  group: 'fn_compute',
  rack: 'r1',
  rackGroup: 'rack_r1',
  island: null,
  hw: 'hw_x',
  os: 'os_y',
  packs: {},
  fed: 'ok',
  hiddenError: false,
  latched: false,
  failed: [],
  notChecked: [],
  noneChecked: false,
  neverProbed: false,
  power: 'on',
  slurm,
  draining: false,
  notResponding: false,
  slurmReason: '',
  slurmReasonAt: null,
  partitions: [],
});
const hosts = new Map(
  [host('c001', 'idle'), host('c002', 'drain'), host('io01', null)].map((h) => [h.name, h])
);
const parse = (input: string) => parseNodeset(input, acceptSlurmNode(hosts));

describe('the node set of the form', () => {
  it('takes Slurm nodes, each one once', () => {
    expect(parse('c[001-002],c001')).toEqual({ hosts: ['c001', 'c002'] });
  });

  it('refuses a storage host, naming it', () => {
    expect(parse('io01')).toEqual({ error: 'Not Slurm nodes: io01' });
  });

  it('refuses the whole set when one host is refused, never part of it', () => {
    expect(parse('c001,io01')).toEqual({ error: 'Not Slurm nodes: io01' });
    expect(parse('c001,zz9')).toEqual({ error: 'Not in the inventory: zz9' });
  });

  it.each(['c[010-001]', 'c[001-', 'zz9', 'c[001-002]]'])('refuses %s with a message', (input) => {
    expect(parse(input)).toHaveProperty('error');
  });

  it('asks for a node set when it is empty', () => {
    expect(parse('  ')).toEqual({ error: 'Enter a node set' });
  });
});

describe('toggleNode', () => {
  it('adds a node to an empty set, then removes it', () => {
    expect(toggleNode('', 'c001')).toBe('c001');
    expect(toggleNode('c001', 'c001')).toBe('');
  });

  it('adds to a set and folds it', () => {
    expect(toggleNode('c[001-002]', 'c003')).toBe('c[001-003]');
  });

  it('removes a node from the middle of a range', () => {
    expect(toggleNode('c[001-003]', 'c002')).toBe('c[001,003]');
  });

  it('replaces a set that does not parse by the node', () => {
    expect(toggleNode('c[010-001]', 'c005')).toBe('c005');
  });
});

describe('toggleNodes', () => {
  const rack = expand('c[033-064]');

  it('adds the whole rack to a set that holds a part of it, then takes all of it out', () => {
    const joined = toggleNodes('c[001-040]', rack);
    expect(joined).toBe('c[001-064]');
    expect(toggleNodes(joined, rack)).toBe('c[001-032]');
  });

  it('counts a name given twice once, on the way in and on the way out', () => {
    expect(toggleNodes('', ['c001', 'c001'])).toBe('c001');
    expect(toggleNodes('c[001-002]', ['c001', 'c001'])).toBe('c002');
  });

  it('replaces a set that does not parse by the rack', () => {
    expect(toggleNodes('c[010-001]', rack)).toBe('c[033-064]');
  });
});
