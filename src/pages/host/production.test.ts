import { describe, expect, it } from 'vitest';
import type { Host } from '../../data/model';
import { hostFixture } from './hostFixtures';
import { productionOf } from './production';

const of = (name: Parameters<typeof hostFixture>[0]) => productionOf(hostFixture(name).detail.host);

describe('productionOf', () => {
  it('counts what the Actions menu has an item for', () => {
    expect(of('c017')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c017-mockup')).toEqual({ state: 'out', toHandle: 3 });
    expect(of('c098')).toEqual({ state: 'out', toHandle: 1 });
    expect(of('g013')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c211')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('c212')).toEqual({ state: 'out', toHandle: 2 });
    expect(of('io01')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('puts a healthy host in production', () => {
    expect(of('c001')).toEqual({ state: 'in' });
  });

  it('says unknown, and which pack, when a needed pack is stale or never answered', () => {
    expect(of('stale-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
    expect(of('never-probed')).toEqual({ state: 'unknown', pack: 'supervision' });
  });

  it('keeps an acknowledged host that still fails out of production, with nothing to handle', () => {
    const host: Host = {
      ...hostFixture('c001').detail.host,
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      latched: false,
    };
    expect(productionOf(host)).toEqual({ state: 'out', toHandle: 0 });
  });

  it('does not count a drain it cannot trust: c017 with stale Slurm is out with 1', () => {
    const host: Host = {
      ...hostFixture('c017').detail.host,
      packs: { supervision: 'error', operation: 'ok', slurm: 'unknown' },
    };
    expect(productionOf(host)).toEqual({ state: 'out', toHandle: 1 });
  });

  it('ignores Operation and a host that is not a Slurm node', () => {
    const host: Host = {
      ...hostFixture('io01').detail.host,
      packs: { supervision: 'ok', operation: 'unknown' },
    };
    expect(productionOf(host)).toEqual({ state: 'in' });
  });
});
