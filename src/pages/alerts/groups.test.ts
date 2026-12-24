import { describe, expect, it } from 'vitest';
import type { Alert } from '../../data/model';
import { groupAlerts } from './groups';

let id = 0;
const alert = (name: string, over: Partial<Alert> = {}): Alert => ({
  fp: `a-${++id}`,
  name,
  severity: 'warning',
  host: 'c001',
  summary: '',
  since: 0,
  state: 'firing',
  labels: {},
  ...over,
});

describe('groupAlerts', () => {
  it('groups by name, with the worst severity, and keeps the order of the alerts', () => {
    const alerts = [
      alert('Memory', { host: 'c002' }),
      alert('Down'),
      alert('Memory', { severity: 'critical', state: 'silenced' }),
    ];
    expect(groupAlerts(alerts)).toEqual([
      {
        name: 'Memory',
        severity: 'critical',
        alerts: [alerts[0], alerts[2]],
        firing: 1,
        racks: [],
        hosts: 'c[001-002]',
      },
      expect.objectContaining({ name: 'Down', alerts: [alerts[1]] }),
    ]);
  });

  it('puts the worst severity first, then the most firing, then by name', () => {
    const alerts = [
      alert('Info', { severity: 'info' }),
      alert('B'),
      alert('A'),
      alert('Twice'),
      alert('Twice'),
      alert('Critical', { severity: 'critical', state: 'silenced' }),
    ];
    const names = groupAlerts(alerts).map((g) => g.name);
    expect(names).toEqual(['Critical', 'Twice', 'A', 'B', 'Info']);
  });
});
