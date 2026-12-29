import { describe, expect, it } from 'vitest';
import { happened, HAPPENED_MAX } from './happened';
import type { ActionJob, ClusterEvent } from './model';
import { expand } from './nodeset';

const T = Date.UTC(2026, 11, 11, 9, 0, 0);
const SECOND = 1000;
const HOUR = 3600 * SECOND;
const ID = 'd405bbf2-6230-45c3-a4ec-4645d2376199';

let next = 0;
const event = (
  kind: ClusterEvent['kind'],
  host: string | null,
  over: Partial<ClusterEvent> = {}
): ClusterEvent => ({
  id: `e${next++}`,
  ts: T,
  host,
  src: 'supervision',
  kind,
  text: 'fan',
  user: 'jdoe',
  ...over,
});

const line = (
  src: ClusterEvent['src'],
  action: string,
  hosts: string,
  over: Partial<ClusterEvent> = {},
  audit: Partial<NonNullable<ClusterEvent['audit']>> = {}
): ClusterEvent => {
  const names = expand(hosts);
  const message = audit.message ?? 'fan';
  return event('AUDIT', names.length === 1 ? names[0]! : null, {
    src,
    text: `${action}: ${message}`,
    audit: { action, accepted: true, hosts: names, jobId: null, ...audit, message },
    ...over,
  });
};

const job = (over: Partial<ActionJob> = {}): ActionJob => ({
  id: ID,
  pack: 'slurm',
  action: 'drain',
  hosts: ['c001'],
  by: 'jdoe',
  reason: 'why',
  state: 'success',
  message: '',
  started: T - SECOND,
  ended: T,
  done: 1,
  results: { c001: { ok: true, detail: '' } },
  ...over,
});

const told = (
  events: ClusterEvent[],
  actions: ActionJob[] = [],
  options: Partial<Parameters<typeof happened>[2]> = {}
) => happened(events, actions, { only: 'all', since: null, ...options });

/** Each row in short: "job drain c001", "AUDIT drain c001", "Error c001". */
const rowsOf = (...given: Parameters<typeof told>) =>
  told(...given).map((row) =>
    row.kind === 'job'
      ? `job ${row.job.action} ${row.job.hosts.join()}`
      : [row.event.kind, row.event.audit?.action, row.event.hosts.join()]
          .filter((part) => part !== undefined)
          .join(' ')
  );

describe('happened', () => {
  describe('tells an action of a pack once', () => {
    const drain = (audit = {}) =>
      line(
        'slurm',
        'drain',
        'c001',
        {},
        { jobId: ID, message: `Job ${ID}, reason: why`, ...audit }
      );

    it('by its job, which has the result', () => {
      expect(rowsOf([drain()], [job()])).toEqual(['job drain c001']);
    });

    it('by its audit line, once its job has left the list', () => {
      const other = job({ id: 'another', hosts: ['c002'] });
      expect(rowsOf([drain()], [other])).toEqual(['AUDIT drain c001', 'job drain c002']);
    });

    it('but both the job and a line that refused it', () => {
      expect(rowsOf([drain({ accepted: false })], [job()])).toEqual([
        'AUDIT drain c001',
        'job drain c001',
      ]);
    });

    it('but both the job and a line whose text alone names it', () => {
      const message = `c001 acknowledged (see job ${ID})`;
      const ack = line('supervision', 'acknowledge', 'c001', {}, { message });
      expect(rowsOf([ack], [job()])).toEqual(['AUDIT acknowledge c001', 'job drain c001']);
    });

    it('a probe by its line: a real Supervision gives no list of its jobs', () => {
      const probe = line('supervision', 'probe', 'c001', {}, { jobId: ID });
      const jobs = [job({ pack: 'supervision', action: 'probe' })];
      expect(rowsOf([probe], jobs)).toEqual(['AUDIT probe c001']);
      expect(rowsOf([], jobs)).toEqual([]);
    });
  });

  describe('of an action that Supervision has an event of', () => {
    const start = (hosts: string, over = {}, audit = {}) =>
      line('supervision', 'maintenance.start', hosts, over, audit);
    const own = (host: string, over: Partial<ClusterEvent> = {}) =>
      event('MaintenanceStart', host, over);

    it('has the lines alone, on one row, without its events', () => {
      expect(rowsOf([start('c211'), start('c212')])).toEqual(['AUDIT maintenance.start c211,c212']);
    });

    it.each([
      ['a line per host', [start('c211'), start('c212')]],
      ['one line, as the demo writes it', [start('c[211-212]')]],
    ])('has its events alone, for %s', (_, lines) => {
      expect(rowsOf([own('c211'), own('c212'), ...lines])).toEqual(['MaintenanceStart c211,c212']);
    });

    it('has both when an event is missing on one of the hosts', () => {
      expect(rowsOf([own('c211'), start('c[211-212]')])).toEqual([
        'MaintenanceStart c211',
        'AUDIT maintenance.start c211,c212',
      ]);
    });

    it('has the line of a request that failed', () => {
      const failed = line('supervision', 'maintenance.stop', 'c211', {}, { accepted: false });
      const events = [event('MaintenanceEnd', 'c211'), failed];
      expect(rowsOf(events)).toEqual(['MaintenanceEnd c211', 'AUDIT maintenance.stop c211']);
    });

    it('has both when the event is of another host', () => {
      const events = [start('c211'), own('c300', { ts: T - HOUR })];
      expect(rowsOf(events)).toEqual(['AUDIT maintenance.start c211', 'MaintenanceStart c300']);
    });

    it.each([
      ['10 s', 10 * SECOND, 1],
      ['more than 10 s', 10 * SECOND + 1, 2],
    ])('pairs them within 10 s: %s apart', (_, apart, rows) => {
      expect(told([start('c211'), own('c211', { ts: T - apart })])).toHaveLength(rows);
      expect(told([own('c211', { ts: T + apart }), start('c211')])).toHaveLength(rows);
    });

    it('keeps a line that names no host of the site', () => {
      expect(rowsOf([start('c211', {}, { hosts: [] })])).toEqual(['AUDIT maintenance.start c211']);
    });

    it.each([
      ['acknowledge', 'Acknowledge'],
      ['maintenance.start', 'MaintenanceStart'],
      ['maintenance.stop', 'MaintenanceEnd'],
      ['note', 'Note'],
    ] as const)('pairs %s with %s', (action, kind) => {
      expect(rowsOf([event(kind, 'c001'), line('supervision', action, 'c001')])).toEqual([
        `${kind} c001`,
      ]);
    });
  });

  it('puts the probes of 32 nodes, a job each, on one row', () => {
    const names = expand('c[129-160]');
    const lines = names.map((name, i) => {
      const jobId = ID.slice(0, -2) + String(10 + i);
      const message = `Probe requested, job ${jobId}`;
      return line('supervision', 'probe', name, { ts: T - i * 100 }, { jobId, message });
    });
    expect(told(lines)).toMatchObject([{ kind: 'event', event: { hosts: names } }]);
  });

  it('keeps apart what two people did', () => {
    const events = [
      event('Acknowledge', 'c001', { user: 'alice' }),
      event('Acknowledge', 'c002', { user: 'bob' }),
    ];
    expect(told(events)).toHaveLength(2);
  });

  it('puts a mass event on one row', () => {
    const errors = expand('c[001-031]').map((name) => event('Error', name));
    expect(told(errors)).toHaveLength(1);
  });

  it('goes back to `since`, for the jobs too', () => {
    const old = [job({ started: T - 4 * 24 * HOUR })];
    const events = [event('Error', 'c001', { ts: T - 25 * HOUR })];
    expect(told(events, old, { since: T - 24 * HOUR })).toEqual([]);
    expect(told(events, old)).toHaveLength(2);
  });

  it('gives the newest first, dated by the start of a job', () => {
    const events = [
      event('Error', 'c001', { ts: T + 1 }),
      event('Resolved', 'c002', { ts: T - 1 }),
    ];
    expect(told(events, [job({ started: T })]).map(({ kind, ts }) => [kind, ts])).toEqual([
      ['event', T + 1],
      ['job', T],
      ['event', T - 1],
    ]);
  });

  it('stops at the 30 newest', () => {
    const errors = Array.from({ length: 40 }, (_, i) =>
      event('Error', 'c001', { ts: T - i * SECOND })
    );
    const rows = told(errors);
    expect(rows).toHaveLength(HAPPENED_MAX);
    expect(rows.at(-1)!.ts).toBe(T - 29 * SECOND);
  });

  describe('with the actions alone', () => {
    it('leaves out what nobody did', () => {
      const kinds = ['Error', 'Action', 'Firing', 'Resolved'] as const;
      const done = ['Acknowledge', 'MaintenanceStart', 'MaintenanceEnd', 'Note'] as const;
      const events = [...kinds, ...done].map((kind) => event(kind, 'c001'));
      const rows = rowsOf([...events, line('slurm', 'resume', 'c001')], [job()], {
        only: 'actions',
      });
      expect(rows).toEqual([
        ...done.map((kind) => `${kind} c001`),
        'AUDIT resume c001',
        'job drain c001',
      ]);
    });

    it('finds the job behind 200 newer errors', () => {
      const errors = Array.from({ length: 200 }, (_, i) =>
        event('Error', 'c001', { ts: T + (200 - i) * SECOND })
      );
      expect(rowsOf(errors, [job()], { only: 'actions' })).toEqual(['job drain c001']);
    });
  });
});
