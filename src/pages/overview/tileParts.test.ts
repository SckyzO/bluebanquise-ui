import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { DEFAULT_CONFIG, DEFAULT_OPERATIONS } from '../../config';
import type { Alert, Host } from '../../data/model';
import { expand } from '../../data/nodeset';
import {
  makeAlert,
  makeHost,
  makeHosts,
  NOW,
  playScenario,
  seededOps,
  type Ops,
} from '../operations/fixtures/ops';
import { stagesInput } from '../operations/fixtures/stages';
import { itemsOf } from '../operations/issues';
import { stagesOf, type Row } from '../operations/stages';
import type { Stage } from '../operations/types';
import { computeOf, infrastructureOf, type RedRule } from './tileCounts';
import {
  alertParts,
  alertsLine,
  computeParts,
  cpuParts,
  infrastructureParts,
  issueParts,
  jobParts,
  spoken,
  type TilePart,
} from './tileParts';

const RULE: RedRule = { percent: 5, rack: true, whole: 75 };

/** "Down 1 bad diamond" */
const said = (parts: readonly TilePart[]) =>
  parts.map((p) => `${p.label} ${p.value} ${p.tone} ${p.shape}`);
const rowsOf = (counts: Partial<Record<Stage, number>>): Row[] =>
  Object.entries(counts).flatMap(([stage, n]) =>
    Array.from({ length: n }, () => ({ stage }) as Row)
  );
const alertsOf = (n: number, over: Partial<Alert>) =>
  Array.from({ length: n }, (_, i) => makeAlert({ name: `A${i}`, host: `c${i}`, ...over }));
const compute = (hosts: Host[]) => computeOf(hosts, RULE);

describe('the parts of the issues', () => {
  it('leave out those that are back', () => {
    const rows = rowsOf({ detected: 5, taken: 3, maintenance: 2, back: 4 });
    expect(said(issueParts(rows))).toEqual([
      'Nobody 5 bad diamond',
      'Taken 3 warn square',
      'Maint. 2 free hatched',
    ]);
  });

  it('are none with no issue, and nothing is said of them', () => {
    expect(issueParts(rowsOf({ back: 4 }))).toEqual([]);
    expect(spoken([])).toBe('');
  });
});

describe('the parts of the alerts', () => {
  const firing = [
    ...alertsOf(3, { severity: 'warning' }),
    ...alertsOf(5, { severity: 'critical' }),
    ...alertsOf(1, { severity: 'info' }),
  ];

  it('go from the most severe, and are said in words', () => {
    expect(said(alertParts(firing))).toEqual([
      'Critical 5 bad diamond',
      'Warning 3 warn square',
      'Info 1 free square',
    ]);
    expect(spoken(alertParts(firing))).toBe('Critical 5, Warning 3, Info 1');
  });

  it('say thousands with their space', () => {
    expect(spoken(alertParts(alertsOf(1200, { severity: 'info' })))).toBe('Info 1\u00a0200');
  });

  const silenced = (n: number) => alertsOf(n, { state: 'silenced' });
  const inhibited = alertsOf(1, { state: 'inhibited', host: null });
  const nowhere = alertsOf(1, { host: null });
  it.each<[string, Alert[]]>([
    ['2 silenced', [...firing, ...silenced(2), ...inhibited]],
    ['1 about no host, 1 silenced', [...firing, ...nowhere, ...silenced(1)]],
    ['1 about no host', [...firing, ...nowhere]],
    ['none silenced', [...firing, ...inhibited]],
    // A silenced alert is not counted, so nothing is said of its host.
    ['1 silenced', alertsOf(1, { state: 'silenced', host: null })],
  ])('come with a line: %s', (line, alerts) => {
    expect(alertsLine(alerts)).toBe(line);
  });
});

describe('the parts of Compute', () => {
  const nodes = (slurm: Host['slurm'], nodeset: string, over: Partial<Host> = {}) =>
    makeHosts(nodeset, { slurm, ...over });

  it.each<[string, Host[], string[], string]>([
    [
      'an ordinary day',
      [
        ...nodes('alloc', 'c[001-363]'),
        ...nodes('idle', 'c[364-442]'),
        ...nodes('drain', 'c[443-447]'),
        ...nodes('down', 'c448'),
      ],
      [
        'Working 363 good square',
        'Idle 79 free square',
        'Drained 5 warn hatched',
        'Down 1 bad diamond',
      ],
      '6 out of production',
    ],
    [
      'a rack drained and silent, 5 others drained',
      [
        ...nodes('mix', 'c[001-411]'),
        ...nodes('drain', 'c[412-443]', { rack: 'r05', notResponding: true }),
        ...nodes('drain', 'c[444-448]'),
      ],
      ['Working 411 good square', 'Drained 5 warn hatched', 'Down 32 bad diamond'],
      'rack r05 is down',
    ],
    [
      '32 resuming',
      [...nodes('alloc', 'c[001-416]'), ...nodes('resuming', 'c[417-448]')],
      ['Working 416 good square', 'Resuming 32 warn hollow'],
      '32 out of production',
    ],
    ['all at work', nodes('alloc', 'c[001-448]'), ['Working 448 good square'], 'all in production'],
  ])('%s', (_, hosts, parts, line) => {
    const counts = compute(hosts);
    expect(said(computeParts(counts))).toEqual(parts);
    expect(counts.line).toBe(line);
  });
});

it('gives the parts of the infrastructure', () => {
  const bent: Record<string, Host['fed']> = { io01: 'error', io02: 'maintenance', io03: 'unknown' };
  const hosts = expand('io[01-40]').map((name) =>
    makeHost(name, { slurm: null, fed: bent[name] ?? 'ok' })
  );
  expect(said(infrastructureParts(infrastructureOf(hosts, true, RULE)))).toEqual([
    'OK 37 good square',
    'Error 1 bad diamond',
    'Maint. 1 free hatched',
    'Unknown 1 quiet circle',
  ]);
});

it('gives the parts of the jobs', () => {
  expect(said(jobParts({ running: 115, pending: 45 }))).toEqual([
    'Running 115 good square',
    'Pending 45 quiet circle',
  ]);
  expect(said(jobParts({ running: 0, pending: 45 }))).toEqual(['Pending 45 quiet circle']);
});

it.each([
  [80.7, ['Allocated 81 cpu square', 'Free 19 quiet circle']],
  [100, ['Allocated 100 cpu square']],
  [0, ['Free 100 quiet circle']],
])('gives the parts of the CPUs at %d %%', (percent, parts) => {
  expect(said(cpuParts(percent))).toEqual(parts);
});

describe('the parts on the demo', () => {
  const sum = (parts: TilePart[]) => parts.reduce((n, p) => n + p.value, 0);
  const expectWhole = ({ snapshot, board, details }: Ops) => {
    const counts = compute(snapshot.hosts);
    expect(counts.total).toBe(448);
    expect(sum(computeParts(counts))).toBe(448);
    const hostDown = DEFAULT_CONFIG.alerts.hostDown;
    const items = itemsOf(snapshot, board, details, DEFAULT_OPERATIONS, hostDown);
    const { rows, counters } = stagesOf(stagesInput({ items, board, snapshot, details }));
    expect(counters.detected.count).toBeGreaterThan(0);
    expect(issueParts(rows)[0]).toMatchObject({
      label: 'Nobody',
      value: counters.detected.count,
    });
  };

  it('are all the nodes, and the issues that Now has as Detected', () => {
    expectWhole(seededOps());
  });

  it('are so when a rack falls', () => {
    vi.useFakeTimers({ now: NOW });
    onTestFinished(() => void vi.useRealTimers());
    const play = playScenario('rack');
    play.step(2);
    expectWhole(play.ops());
    play.unsubscribe();
  });
});
