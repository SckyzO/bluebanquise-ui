import { describe, expect, it } from 'vitest';
import type { SlurmHosts, SlurmNodeAnswer } from '../wire';
import { fromSlurmHosts, reasonTime } from './slurmNodes';

const node = (host: string, reason: string, reason_time: string): SlurmNodeAnswer => ({
  host,
  group: 'fn_compute',
  slurm_state: reason === '' ? 'idle' : 'drained',
  reason,
  reason_time,
  partitions: ['cpu'],
  state: reason === '' ? 'ok' : 'maintenance',
  text: 'x',
  drained: reason !== '',
  as_of: 1_794_746_700,
});
const answer = (hosts: SlurmNodeAnswer[]): SlurmHosts => ({
  hosts,
  counts: { ok: 0, error: 0, maintenance: 0, unknown: 0 },
  cpus: { allocated: 0, idle: 0, other: 0, total: 0 },
  jobs: { running: 0, pending: 0 },
  as_of: 1_794_746_700,
  error: null,
  refresh: 30,
});

describe('reasonTime', () => {
  it('reads the sinfo time as local time', () => {
    expect(reasonTime('2026-12-11T14:05:33')).toBe(new Date(2026, 11, 11, 14, 5, 33).getTime());
  });

  it.each(['', 'Unknown', '2026-12-11', '2026-12-11 14:05:33', '2026-13-45T99:00:00x'])(
    'gives null for %j',
    (text) => {
      expect(reasonTime(text)).toBeNull();
    }
  );
});

describe('fromSlurmHosts', () => {
  it('gives the reason of each node as Slurm stores it, even when it holds ": "', () => {
    const nodes = fromSlurmHosts(
      answer([
        node('c001', '', ''),
        node('c017', '[supervision] ssh_check_dmesg_errors', '2026-12-11T10:00:00'),
        node('c145', 'Not responding', ''),
      ])
    );
    expect(nodes.get('c017')).toMatchObject({
      reason: '[supervision] ssh_check_dmesg_errors',
      reasonAt: new Date(2026, 11, 11, 10).getTime(),
    });
    expect(nodes.get('c001')).toMatchObject({ reason: '', reasonAt: null });
    expect(nodes.get('c145')).toMatchObject({ reason: 'Not responding', reasonAt: null });
  });

  it('keeps the partitions of each node', () => {
    const nodes = fromSlurmHosts(
      answer([{ ...node('c001', '', ''), partitions: ['cpu', 'debug'] }, node('c002', '', '')])
    );
    expect(nodes.get('c001')?.partitions).toEqual(['cpu', 'debug']);
    expect(nodes.get('c002')?.partitions).toEqual(['cpu']);
  });
});
