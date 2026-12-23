import { describe, expect, it } from 'vitest';
import type { Alert } from '../../data/model';
import { firingAlerts } from './stats';

const alert = (name: string, severity: Alert['severity'], since: number): Alert => ({
  fp: name,
  name,
  severity,
  host: null,
  summary: name,
  since,
  state: 'firing',
  labels: { alertname: name },
});

describe('firingAlerts', () => {
  it('lists the most severe first, then the newest', () => {
    const list = [
      alert('old warning', 'warning', 100),
      alert('old info', 'info', 200),
      alert('old critical', 'critical', 300),
      alert('new warning', 'warning', 900),
      alert('new critical', 'critical', 800),
      { ...alert('silenced', 'critical', 999), state: 'silenced' as const },
    ];
    expect(firingAlerts(list).map((a) => a.name)).toEqual([
      'new critical',
      'old critical',
      'new warning',
      'old warning',
      'old info',
    ]);
  });
});
