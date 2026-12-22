import { describe, expect, it } from 'vitest';
import type { ProbeDef } from '../model';
import type { SupervisionEvents, SupervisionHostDetail } from '../wire';
import { fromSupervisionEvents, fromSupervisionHost } from './supervision';

// Shapes from bluebanquise_supervision (lib/common.py read_events, README "Probe jobs") and
// bluebanquise_operation (lib/common.py request_job).
describe('fromSupervisionEvents', () => {
  const events: Record<string, SupervisionEvents> = {
    c001: {
      events: [
        { number: 1, kind: 'Error', time: '2026-11-05T10:15:00+01:00', message: 'Failed: ssh' },
        {
          number: 2,
          kind: 'Action',
          time: '2026-11-05T10:15:02+01:00',
          message: 'on_fail exited with code 0',
        },
        {
          number: 3,
          kind: 'Acknowledge',
          time: '2026-11-05T11:00:00+01:00',
          by: 'jdoe',
          message: 'disk replaced',
        },
      ],
    },
    c002: {
      events: [
        {
          number: 1,
          kind: 'MaintenanceStart',
          time: '2026-11-05T10:30:00+01:00',
          by: 'jdoe',
          message: 'seen',
        },
      ],
    },
  };

  it('gives the events of every host, newest first, times in ms', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => `${e.host}#${e.kind}`)).toEqual([
      'c001#Acknowledge',
      'c002#MaintenanceStart',
      'c001#Action',
      'c001#Error',
    ]);
    expect(list[3]).toEqual({
      id: 'supervision/c001/1',
      ts: Date.UTC(2026, 10, 5, 9, 15, 0),
      host: 'c001',
      src: 'supervision',
      kind: 'Error',
      text: 'Failed: ssh',
      user: 'supervision',
    });
  });

  it('an event of the probe daemon has no author, a user event has one', () => {
    const list = fromSupervisionEvents(events);
    expect(list.map((e) => e.user)).toEqual(['jdoe', 'jdoe', 'supervision', 'supervision']);
  });

  it('gives every event a unique id', () => {
    const list = fromSupervisionEvents(events);
    expect(new Set(list.map((e) => e.id)).size).toBe(list.length);
  });
});

describe('fromSupervisionHost', () => {
  const probes: ProbeDef[] = [
    { id: 'ssh', args: '', viaSsh: false },
    { id: 'ssh_check_services', args: 'sshd', viaSsh: true },
    { id: 'drift', args: '', viaSsh: true },
  ];
  const ok = { args: '', exit_code: 0, error: false, duration: 1, stdout: '', stderr: '' };
  const detail = (over: Partial<SupervisionHostDetail> = {}): SupervisionHostDetail => ({
    summary: {
      host: 'c001',
      group: 'fn_compute',
      state: 'error',
      latched: true,
      maintenance: false,
      last_probe: '2026-11-05T10:15:00+01:00',
      failed: ['ssh_check_services', 'drift'],
    },
    maintenance: { active: false, since: null, by: null, reason: null },
    probes: {
      host: 'c001',
      started: '2026-11-05T10:14:58+01:00',
      finished: '2026-11-05T10:15:00+01:00',
      request_id: null,
      ssh: true,
      failed: ['ssh_check_services', 'drift'],
      probes: {
        ssh: ok,
        ssh_check_services: { ...ok, error: true, exit_code: 2, stderr: 'sshd inactive' },
      },
      drift: { error: true, duration: 1, findings: ['kernel differs'], stderr: '' },
    },
    ...over,
  });

  it('gives each probe of the group in its order, with the output of the failed ones', () => {
    const { probes: list, lastProbe } = fromSupervisionHost(detail(), probes);
    expect(lastProbe).toBe(Date.UTC(2026, 10, 5, 9, 15, 0));
    expect(list).toEqual([
      { id: 'ssh', label: 'SSH reachable', args: '', ok: true, output: '' },
      {
        id: 'ssh_check_services',
        label: 'Services running',
        args: 'sshd',
        ok: false,
        output: 'sshd inactive',
      },
      {
        id: 'drift',
        label: 'Matches the inventory',
        args: '',
        ok: false,
        output: 'kernel differs',
      },
    ]);
  });

  it('does not know the result of a host that was never probed', () => {
    const never = detail({ probes: null });
    never.summary.last_probe = null;
    const result = fromSupervisionHost(never, probes);
    expect(result.lastProbe).toBeNull();
    expect(result.probes.map((p) => p.ok)).toEqual([null, null, null]);
  });

  it('gives the maintenance of a host, null when it is not in maintenance', () => {
    expect(fromSupervisionHost(detail(), probes).maintenance).toBeNull();
    const maint = detail({
      maintenance: {
        active: true,
        since: '2026-11-05T11:00:00+01:00',
        by: 'jdoe',
        reason: 'disk swap',
      },
    });
    expect(fromSupervisionHost(maint, probes).maintenance).toEqual({
      since: Date.UTC(2026, 10, 5, 10, 0, 0),
      by: 'jdoe',
      reason: 'disk swap',
    });
  });
});
