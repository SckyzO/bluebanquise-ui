import { describe, expect, it } from 'vitest';
import amAlerts from './fixtures/am-alerts.json';
import lokiQueryRange from './fixtures/loki-query-range.json';
import promAlerts from './fixtures/prom-alerts.json';
import slurmrestdJobs from './fixtures/slurmrestd-jobs.json';
import slurmSummary from './fixtures/summary-slurm.json';
import supervisionSummary from './fixtures/summary-supervision.json';
import { fromAmAlerts, fromLoki, fromPromAlerts, fromSlurmrestd, fromSummaries } from './normalize';
import type {
  AmAlertV2,
  LokiQueryResponse,
  PromAlertsResponse,
  SlurmrestdJobs,
  SummaryV1,
} from './wire';

// JSON imports are typed with plain strings: the fixtures are the wire, cast as the adapters do.
const supervision = supervisionSummary as SummaryV1;
const slurm = slurmSummary as SummaryV1;
const alerts = amAlerts as AmAlertV2[];
const prometheus = promAlerts as PromAlertsResponse;
// A JSON array is typed string[], never the [time, line] tuple of Loki: cast through unknown.
const loki = lokiQueryRange as unknown as LokiQueryResponse;
const jobs = slurmrestdJobs as SlurmrestdJobs;

// Slurm data is 90 s old here: exactly 3 × its refresh, not stale yet.
const NOW = 1_794_746_790_000;

describe('fromSummaries', () => {
  it('keys the state of every host by pack', () => {
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('c001')).toEqual({ supervision: 'ok', slurm: 'ok' });
    expect(states.get('c003')).toEqual({ supervision: 'maintenance', slurm: 'maintenance' });
  });

  it('a host a pack does not know has no key for that pack', () => {
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('io01')).toEqual({ supervision: 'ok' });
    expect(states.has('c999')).toBe(false);
  });

  it('a host whose data is older than 3 × refresh is unknown, whatever it said', () => {
    // c002 was last probed 6120 s ago, Supervision refreshes every 1800 s.
    const states = fromSummaries([supervision, slurm], NOW);
    expect(states.get('c002')).toEqual({ supervision: 'unknown', slurm: 'error' });
  });

  it('one second later, the whole Slurm summary is old', () => {
    const states = fromSummaries([supervision, slurm], NOW + 1000);
    expect(states.get('c001')?.slurm).toBe('unknown');
    expect(states.get('c002')?.slurm).toBe('unknown');
    expect(states.get('c003')?.slurm).toBe('unknown');
    expect(states.get('c001')?.supervision).toBe('ok');
  });
});

describe('fromAmAlerts', () => {
  it('a suppressed alert is silenced', () => {
    const [clockSkew] = fromAmAlerts(alerts);
    expect(clockSkew).toEqual({
      fp: '8d3a1f0c2b7e4a96',
      name: 'NodeClockSkew',
      severity: 'warning',
      host: 'svc4',
      summary: 'Clock of svc4 is 2.4 s off',
      since: Date.parse('2026-11-15T09:30:00.000Z'),
      state: 'silenced',
    });
  });

  it('an active alert is firing and keeps its rack label', () => {
    const nodeDown = fromAmAlerts(alerts)[1];
    expect(nodeDown.state).toBe('firing');
    expect(nodeDown.severity).toBe('critical');
    expect(nodeDown.host).toBe('c129');
    expect(nodeDown.rack).toBe('r05');
  });

  it('an unprocessed alert is firing, and an alert without a host label has no host', () => {
    // Alertmanager never holds a pending alert: unprocessed is a firing one not grouped yet.
    const drained = fromAmAlerts(alerts)[2];
    expect(drained.state).toBe('firing');
    expect(drained.host).toBeNull();
    expect(drained.severity).toBe('info');
    expect('rack' in drained).toBe(false);
  });

  it('an alert suppressed by an inhibition only is inhibited', () => {
    const inhibited: AmAlertV2 = {
      ...alerts[1],
      status: {
        state: 'suppressed',
        silencedBy: [],
        inhibitedBy: ['a4c9e2d17b3f5068'],
        mutedBy: [],
      },
    };
    expect(fromAmAlerts([inhibited])[0].state).toBe('inhibited');
  });

  it('a silence wins over an inhibition', () => {
    const both: AmAlertV2 = {
      ...alerts[1],
      status: {
        state: 'suppressed',
        silencedBy: ['3f6e8a52-1c4d-4b7a-9e0f-2a5b6c7d8e9f'],
        inhibitedBy: ['a4c9e2d17b3f5068'],
        mutedBy: [],
      },
    };
    expect(fromAmAlerts([both])[0].state).toBe('silenced');
  });

  it('an alert muted by a time interval is silenced', () => {
    const muted: AmAlertV2 = {
      ...alerts[1],
      status: { state: 'suppressed', silencedBy: [], inhibitedBy: [], mutedBy: ['ops'] },
    };
    expect(fromAmAlerts([muted])[0].state).toBe('silenced');
  });

  it('a missing or unknown severity reads as warning', () => {
    const noSeverity: AmAlertV2 = {
      ...alerts[1],
      labels: { alertname: 'Custom', host: 'c001' },
    };
    const oddSeverity: AmAlertV2 = {
      ...alerts[1],
      labels: { alertname: 'Custom', severity: 'page' },
    };
    expect(fromAmAlerts([noSeverity, oddSeverity]).map((a) => a.severity)).toEqual([
      'warning',
      'warning',
    ]);
  });
});

describe('fromPromAlerts', () => {
  it('keeps only the pending alerts: firing ones come from Alertmanager', () => {
    const pending = fromPromAlerts(prometheus);
    expect(pending).toHaveLength(1);
    expect(pending[0]).toEqual({
      fp: 'alertname=NodeMemoryPressure,host=c288,severity=warning',
      name: 'NodeMemoryPressure',
      severity: 'warning',
      host: 'c288',
      summary: 'Memory available below 5% on c288',
      since: Date.parse('2026-11-15T12:29:20.123Z'),
      state: 'pending',
    });
  });
});

describe('fromLoki', () => {
  it('merges two streams into one list sorted by time, oldest first', () => {
    const lines = fromLoki(loki);
    expect(lines.map((l) => l.ts)).toEqual([
      1_794_746_668_250, 1_794_746_669_000, 1_794_746_670_500, 1_794_746_671_000,
    ]);
    expect(lines.map((l) => l.host)).toEqual(['c017', 'mg1', 'c017', 'mg1']);
  });

  it('maps the host, unit and level labels', () => {
    const [first, second] = fromLoki(loki);
    expect(first).toMatchObject({
      host: 'c017',
      unit: 'kernel',
      level: 'error',
      text: 'EXT4-fs error (device nvme0n1p3): ext4_find_entry:1455: inode #131074: comm ls: reading directory lblock 0',
    });
    expect(second).toMatchObject({ host: 'mg1', unit: 'slurmctld', level: 'info' });
  });

  it('gives every line a unique id that does not depend on the order of the answer', () => {
    const lines = fromLoki(loki);
    expect(new Set(lines.map((l) => l.id)).size).toBe(lines.length);
    const reversed: LokiQueryResponse = {
      ...loki,
      data: {
        ...loki.data,
        result: [...loki.data.result].reverse().map((s) => ({
          ...s,
          values: [...s.values].reverse(),
        })),
      },
    };
    expect(fromLoki(reversed).map((l) => l.id)).toEqual(lines.map((l) => l.id));
  });

  it('a stream without a label gives null for it', () => {
    const lines = fromLoki({
      status: 'success',
      data: {
        resultType: 'streams',
        result: [{ stream: { job: 'systemd-journal' }, values: [['1794746671000000000', 'x']] }],
      },
    });
    expect(lines[0]).toMatchObject({ host: null, unit: null, level: null, text: 'x' });
  });
});

describe('fromSlurmrestd', () => {
  it('splits running and pending jobs, keeps their order and drops the others', () => {
    const { running, pending } = fromSlurmrestd(jobs);
    expect(running.map((j) => j.id)).toEqual([48107]);
    expect(pending.map((j) => j.id)).toEqual([48121, 48055]);
  });

  it('reads the fields of a running job, times in ms', () => {
    const [train] = fromSlurmrestd(jobs).running;
    expect(train).toEqual({
      id: 48107,
      name: 'train_llm',
      user: 'cnguyen',
      account: 'ai-lab',
      partition: 'gpu',
      nodes: 'g042',
      cpus: 96,
      start: 1_794_727_590_000,
      submit: 1_794_727_500_000,
      reason: 'None',
    });
  });

  it('a start time that is unset or 0 is null', () => {
    const [resources, requeued] = fromSlurmrestd(jobs).pending;
    expect(resources.start).toBeNull();
    expect(requeued.start).toBeNull();
    expect(requeued.reason).toBe('Requeued');
    expect(requeued.submit).toBe(1_794_746_600_000);
  });
});
