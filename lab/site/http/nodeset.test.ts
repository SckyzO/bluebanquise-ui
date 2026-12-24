import { describe, expect, it } from 'vitest';
import { nodesetSize, readHosts, type NodesetWords } from './nodeset';

const KNOWN = ['c001', 'c002', 'c003', 'c004', 'login1'];
const OPERATION: NodesetWords = {
  noun: 'host',
  known: 'this pack knows 5',
  unknown: 'not hosts of this pack (no BMC in the inventory)',
};
const SLURM: NodesetWords = { noun: 'node', known: 'Slurm has 5', unknown: 'not Slurm nodes' };

describe('nodesetSize', () => {
  it('counts the names of a nodeset, as the packs do', () => {
    expect(nodesetSize('c[001-004],login1')).toBe(5);
    expect(nodesetSize('r[1-2]c[1-3]')).toBe(6);
    expect(nodesetSize('c[1,3,5-7]')).toBe(5);
    expect(nodesetSize('c001')).toBe(1);
  });

  it('answers null for what it cannot count', () => {
    expect(nodesetSize('c[1-x]')).toBeNull();
    expect(nodesetSize('c[1-2')).toBeNull();
    expect(nodesetSize('c1-2]')).toBeNull();
    expect(nodesetSize('c[[1-2]]')).toBeNull();
    expect(nodesetSize('c[]')).toBeNull();
  });
});

describe('readHosts', () => {
  it.each([OPERATION, SLURM])('reads the hosts of a nodeset ($noun)', (words) => {
    expect(readHosts({ hosts: ' c[001-002],login1 ' }, KNOWN, words)).toEqual({
      hosts: ['c001', 'c002', 'login1'],
    });
  });

  it('gives the hosts in the order of ClusterShell: by prefix, then by number, each one once', () => {
    const known = ['c001', 'c002', 'c010', 'g001', 'login', 'login1', 'login2', 'login10'];
    const hostsOf = (hosts: string) => readHosts({ hosts }, known, OPERATION);
    expect(hostsOf('g001,c010,c002')).toEqual({ hosts: ['c002', 'c010', 'g001'] });
    expect(hostsOf('login10,login2,login')).toEqual({ hosts: ['login', 'login2', 'login10'] });
    expect(hostsOf('c002,c[001-002],c002')).toEqual({ hosts: ['c001', 'c002'] });
  });

  it('names the unknown hosts in that order too', () => {
    expect(readHosts({ hosts: 'x1,c999,c001' }, KNOWN, OPERATION)).toEqual({
      error: 'not hosts of this pack (no BMC in the inventory): c999,x1',
    });
  });

  it.each([
    [{}, 'hosts is needed: a host or a nodeset, for example c[001-004]'],
    [{ hosts: 4 }, 'hosts is needed: a host or a nodeset, for example c[001-004]'],
    [{ hosts: '  ' }, 'hosts is needed: a host or a nodeset, for example c[001-004]'],
    [
      { hosts: 'c001;rm' },
      'hosts must be host names, ranges and lists, for example c[001-004],login1',
    ],
    [
      { hosts: 'c'.repeat(1001) },
      'hosts must be host names, ranges and lists, for example c[001-004],login1',
    ],
    [{ hosts: 'c[1-x]' }, 'hosts is not a valid nodeset: c[1-x]'],
    [{ hosts: 'c[1-99999999]' }, 'hosts gives 99999999 hosts, this pack knows 5'],
    [{ hosts: 'c[5-2]' }, 'hosts is not a valid nodeset: The range 5-2 goes backwards in "c[5-2]"'],
    [{ hosts: 'c001,c999,nope' }, 'not hosts of this pack (no BMC in the inventory): c999,nope'],
  ])('refuses %j with a message', (body, error) => {
    expect(readHosts(body, KNOWN, OPERATION)).toEqual({ error });
  });

  it('speaks of nodes for Slurm', () => {
    expect(readHosts({}, KNOWN, SLURM)).toEqual({
      error: 'hosts is needed: a node or a nodeset, for example c[001-004]',
    });
    expect(readHosts({ hosts: 'c[1-99999999]' }, KNOWN, SLURM)).toEqual({
      error: 'hosts gives 99999999 nodes, Slurm has 5',
    });
    expect(readHosts({ hosts: 'c001,x1' }, KNOWN, SLURM)).toEqual({
      error: 'not Slurm nodes: x1',
    });
  });
});
