import { describe, expect, it } from 'vitest';
import type { Alert } from '../../data/model';
import type { Row } from '../operations/stages';
import { causesOf as causesBy, mainName, namesText } from './causes';

const rack = Array.from({ length: 32 }, (_, i) => `c${i + 1}`);
const alert = (name: string, host: string | null, severity: Alert['severity'] = 'critical') =>
  ({ fp: `${name} ${host}`, name, host, severity, state: 'firing', labels: {} }) as Alert;
const row = (title: string, hosts: string[], over: Partial<Row> = {}, racks: string[] = []) =>
  ({ stage: 'detected', hosts, item: { title, racks, rank: 0 }, at: 0, ...over }) as unknown as Row;
const causesOf = (alerts: Alert[], rows: Row[]) => causesBy(alerts, rows, (r) => r.item!.title);

const DOWN = row('Rack r202 is down', rack, {}, ['r202']);
const DOWN_ALERTS = ['NodeDown', 'BlueBanquiseHostError', 'NodeBMCUnreachable'].flatMap((name) =>
  rack.map((host) => alert(name, host, name === 'NodeDown' ? 'critical' : 'warning'))
);
const seen = (alerts: Alert[], rows: Row[]) =>
  causesOf(alerts, rows).map((c) => [c.title, c.severity, c.alerts.length]);

describe('causesOf', () => {
  it('puts the three alerts of each node of a rack that is down under one cause', () => {
    const [cause, ...others] = causesOf(DOWN_ALERTS, [DOWN]);
    expect(others).toEqual([]);
    expect(cause).toMatchObject({ title: 'Rack r202 is down', row: DOWN, severity: 'critical' });
    expect(cause!.alerts).toEqual(DOWN_ALERTS);
    expect(namesText(cause!.alerts)).toBe(
      'BlueBanquiseHostError (32), NodeBMCUnreachable (32), NodeDown (32)'
    );
  });

  it('keeps the order of the stages, leaves out the issues with no alert, and has the others last', () => {
    const alerts = [
      alert('QueueFull', null, 'warning'),
      alert('Load', 'login1', 'info'),
      alert('Hot', 'g1', 'warning'),
      ...DOWN_ALERTS,
    ];
    const rows = [
      DOWN,
      row('Fans', ['x1']),
      row('In maintenance', ['g1'], { stage: 'maintenance' }),
    ];
    expect(seen(alerts, rows)).toEqual([
      ['Rack r202 is down', 'critical', 96],
      ['In maintenance', 'warning', 1],
      ['No cause known', 'warning', 2],
    ]);
  });

  it('has each alert once, whatever the rows say', () => {
    const alerts = [alert('Hot', 'c1'), alert('Hot', 'c2')];
    const causes = causesOf(alerts, [row('A', ['c1', 'c2']), row('B', ['c2'])]);
    expect(causes.flatMap((c) => c.alerts)).toEqual(alerts);
  });

  it('does not take a return to production for a cause', () => {
    const back = row('', ['c1'], { stage: 'back', item: null });
    expect(seen([alert('Hot', 'c1')], [back])).toEqual([['No cause known', 'critical', 1]]);
  });

  it('puts the issues of one title together, and the whole rack before them', () => {
    const rows = [row('Node down', ['c91']), row('Node down', ['c92', 'c93']), DOWN];
    const alerts = [alert('NodeDown', 'c91'), alert('NodeDown', 'c93'), ...DOWN_ALERTS];
    expect(seen(alerts, rows)).toEqual([
      ['Rack r202 is down', 'critical', 96],
      ['Node down', 'critical', 2],
    ]);
    expect(causesOf(alerts, rows)[1]!.row!.hosts).toEqual(['c91', 'c92', 'c93']);
  });

  it('has none without an alert', () => {
    expect(causesOf([], [DOWN])).toEqual([]);
  });
});

describe('namesText', () => {
  it('has the most first, and no count for one', () => {
    const alerts = [alert('Z', 'a'), alert('B', 'a'), alert('B', 'b'), alert('A', 'a')];
    expect(namesText(alerts)).toBe('B (2), A, Z');
  });
});

describe('mainName', () => {
  it('is the name that most of the alerts have', () => {
    expect(mainName([alert('A', 'a'), alert('B', 'a'), alert('B', 'b')])).toBe('B');
  });
});
