import { describe, expect, it } from 'vitest';
import type { Host } from './model';
import { hostFixture } from '../pages/host/fixtures/hosts';
import { latchedAt, productionOf, slurmReasonParts } from './production';

const of = (name: Parameters<typeof hostFixture>[0], on?: string) =>
  productionOf(hostFixture(name, on));

/** A fixture whose host says what `host` changes, with the fixture's own read times. */
const withHost = (name: Parameters<typeof hostFixture>[0], host: Partial<Host>) => {
  const input = hostFixture(name);
  return { ...input, detail: { ...input.detail, host: { ...input.detail.host, ...host } } };
};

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

  it('says unknown for Slurm when Slurm never answered, never In production', () => {
    expect(of('never-slurm')).toEqual({ state: 'unknown', pack: 'slurm' });
  });

  it('counts nothing for a Supervision that never answered: c017 is out with its drain only', () => {
    expect(of('never-supervision', 'c017')).toEqual({ state: 'out', toHandle: 1 });
  });

  it('keeps an acknowledged host that still fails out of production, with nothing to handle', () => {
    const input = withHost('c001', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'ok' },
      latched: false,
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 0 });
  });

  it('does not count a drain it cannot trust: c017 with stale Slurm is out with 1', () => {
    const input = withHost('c017', {
      packs: { supervision: 'error', operation: 'ok', slurm: 'unknown' },
    });
    expect(productionOf(input)).toEqual({ state: 'out', toHandle: 1 });
  });

  it('ignores Operation and a host that is not a Slurm node', () => {
    const input = withHost('io01', { packs: { supervision: 'ok', operation: 'unknown' } });
    expect(productionOf(input)).toEqual({ state: 'in' });
  });
});

describe('latchedAt', () => {
  it('latchedAt is the newest Supervision error, null with none', () => {
    const input = hostFixture('c017');
    const errors = input.events.filter((e) => e.kind === 'Error' && e.src === 'supervision');
    expect(errors.length).toBeGreaterThan(0);
    expect(latchedAt(input.events)).toBe(Math.max(...errors.map((e) => e.ts)));
    expect(latchedAt([])).toBeNull();
  });
});

describe('slurmReasonParts', () => {
  it('reads who wrote a Slurm reason', () => {
    expect(slurmReasonParts('[mlefevre] disk swap')).toEqual({
      by: 'mlefevre',
      reason: 'disk swap',
    });
    expect(slurmReasonParts('Not responding')).toEqual({ by: null, reason: 'Not responding' });
  });
});
