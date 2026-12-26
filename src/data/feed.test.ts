import { describe, expect, it } from 'vitest';
import { readsAt } from './fixtures/snapshot';
import type { ActionJob, Alert, ClusterEvent, Snapshot } from './model';
import { createFeed, GROUP_WAIT_MS } from './feed';

const T0 = Date.UTC(2026, 11, 11, 9, 0, 0);
const CAPS = { events: 400, notifications: 40 };

const alert = (name: string, host: string, state: Alert['state'] = 'firing'): Alert => ({
  fp: `${name}|${host}`,
  name,
  severity: 'critical',
  host,
  rack: 'r01',
  summary: `${host} is not answering`,
  since: T0,
  state,
  labels: { alertname: name },
});

const job = (id: string, state: ActionJob['state'], ok = true): ActionJob => ({
  id,
  pack: 'operation',
  action: 'power off',
  hosts: ['c001', 'c002'],
  by: 'jdoe',
  reason: '',
  state,
  started: T0,
  ended: state === 'running' ? null : T0 + 1000,
  done: state === 'running' ? 0 : 2,
  results: { c001: { ok, detail: '' }, c002: { ok: true, detail: '' } },
});

type Silent = 'alerts' | 'operationJobs' | 'slurmJobs';
/** Neither pack has given its jobs. */
const NO_JOBS: Silent[] = ['operationJobs', 'slurmJobs'];

const snap = (
  t: number,
  alerts: Alert[],
  extra: { actions?: ActionJob[]; events?: ClusterEvent[]; silent?: Silent[] } = {}
) => {
  const now = T0 + t * 1000;
  const reads = readsAt(now);
  // The reads that never answered.
  for (const read of extra.silent ?? []) reads[read] = { asOf: null, failure: null };
  return {
    now,
    reads,
    alerts,
    actions: extra.actions ?? [],
    events: extra.events ?? [],
  } as unknown as Snapshot;
};

const downs = (n: number) =>
  Array.from({ length: n }, (_, i) => alert('NodeDown', `c${String(i + 1).padStart(3, '0')}`));

describe('createFeed notifications', () => {
  it('gives the alerts already firing when the demo starts no notification', () => {
    const feed = createFeed(CAPS);
    expect(feed.observe(snap(0, downs(3))).notifications).toEqual([]);
    expect(feed.observe(snap(10, downs(3))).notifications).toEqual([]);
  });

  it('gives alerts that fire within the group wait one notification, when it ends', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    // 32 alerts over 3 s.
    expect(feed.observe(snap(1, downs(10))).notifications).toEqual([]);
    expect(feed.observe(snap(2, downs(20))).notifications).toEqual([]);
    expect(feed.observe(snap(3, downs(32))).notifications).toEqual([]);
    expect(GROUP_WAIT_MS).toBe(4000);
    expect(feed.observe(snap(4, downs(32))).notifications).toEqual([]);
    const out = feed.observe(snap(5, downs(32)));
    expect(out.notifications).toHaveLength(1);
    expect(out.notifications[0]).toMatchObject({
      ts: T0 + 5000,
      kind: 'alert',
      tone: 'err',
      title: 'NodeDown: 32 alerts, one notification',
      href: '/alerts',
    });
    expect(feed.observe(snap(30, downs(32))).notifications).toHaveLength(1);
  });

  it('names the alert of a group of one, and links to its host', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    feed.observe(snap(1, downs(1)));
    const [n] = feed.observe(snap(5, downs(1))).notifications;
    expect(n).toMatchObject({
      title: 'NodeDown firing',
      body: 'c001 is not answering',
      href: '/hosts/c001',
    });
  });

  it.each([
    ['r01', 'Grouped by Alertmanager (rack="r01")'],
    [undefined, 'Grouped by Alertmanager'],
  ])('lists no host for a group that has none, rack %s', (rack, body) => {
    const feed = createFeed(CAPS);
    const group = downs(2).map((a): Alert => ({ ...a, host: null, rack }));
    feed.observe(snap(0, []));
    feed.observe(snap(1, group));
    const out = feed.observe(snap(5, group));
    expect(out.notifications[0].body).toBe(body);
    expect(out.events[0].text).toBe('NodeDown × 2, one notification');
  });

  it('never notifies for an alert that was silenced, inhibited or resolved during the wait', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    feed.observe(
      snap(1, [alert('NodeDown', 'c001'), alert('NodeDown', 'c002'), alert('NodeDown', 'c003')])
    );
    const out = feed.observe(
      snap(5, [alert('NodeDown', 'c001', 'silenced'), alert('NodeDown', 'c002', 'inhibited')])
    );
    expect(out.notifications).toEqual([]);
  });

  it('counts only the alerts still firing in the group', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    feed.observe(snap(1, downs(3)));
    const out = feed.observe(snap(5, [...downs(2), alert('NodeDown', 'c003', 'silenced')]));
    expect(out.notifications[0].title).toBe('NodeDown: 2 alerts, one notification');
  });

  it('notifies again when a silence ends', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [alert('NodeDown', 'c001', 'silenced')]));
    feed.observe(snap(1, [alert('NodeDown', 'c001')]));
    expect(feed.observe(snap(6, [alert('NodeDown', 'c001')])).notifications).toHaveLength(1);
  });

  it('names a finished job by its action name', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [], { actions: [] }));
    const ack: ActionJob = { ...job('d4', 'success'), pack: 'supervision', action: 'acknowledge' };
    const reset: ActionJob = { ...job('e5', 'failed', false), action: 'power reset' };
    const out = feed.observe(snap(1, [], { actions: [ack, reset] }));
    expect(out.notifications.map((n) => n.title).sort()).toEqual([
      'Operation: Power reset failed',
      'Supervision: Acknowledge error done',
    ]);
  });

  it('a job notification carries its id apart from its body', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [], { actions: [job('b2', 'running')] }));
    const out = feed.observe(snap(1, [], { actions: [job('b2', 'success')] }));
    expect(out.notifications[0]?.job).toBe('b2');
    expect(out.notifications[0]?.body).not.toContain('b2');
  });

  it('notifies for a job that finishes, once, and not for the jobs of the first read', () => {
    const feed = createFeed(CAPS);
    expect(
      feed.observe(snap(0, [], { actions: [job('a1', 'success'), job('b2', 'running')] }))
        .notifications
    ).toEqual([]);
    const out = feed.observe(
      snap(1, [], { actions: [job('a1', 'success'), job('b2', 'success')] })
    );
    expect(out.notifications).toHaveLength(1);
    expect(out.notifications[0]).toMatchObject({
      kind: 'job',
      tone: 'ok',
      title: 'Operation: Power off done',
      body: 'c[001-002]',
      job: 'b2',
    });
    expect(
      feed.observe(snap(2, [], { actions: [job('a1', 'success'), job('b2', 'success')] }))
        .notifications
    ).toHaveLength(1);
    const failed = feed.observe(snap(3, [], { actions: [job('c3', 'failed', false)] }));
    expect(failed.notifications[0]).toMatchObject({
      tone: 'err',
      title: 'Operation: Power off failed',
      body: 'failed on c001',
      job: 'c3',
    });
  });
});

it('createFeed is due once the wait of a group has ended, until the snapshot that notifies it', () => {
  const feed = createFeed(CAPS);
  const alerts = [alert('NodeDown', 'c001')];
  feed.observe(snap(0, []));
  expect(feed.due(T0 + 60_000)).toBe(false);
  feed.observe(snap(1, alerts));
  expect(feed.due(T0 + 1000 + GROUP_WAIT_MS - 1)).toBe(false);
  expect(feed.due(T0 + 1000 + GROUP_WAIT_MS)).toBe(true);
  expect(feed.observe(snap(5, alerts)).notifications).toHaveLength(1);
  expect(feed.due(T0 + 60_000)).toBe(false);
});

describe('createFeed before the first answer', () => {
  it('announces no alert that fires in the first answer of the alerts, and the next one', () => {
    const feed = createFeed(CAPS);
    // Prometheus answered first, with a pending alert.
    const pending = [alert('NodeLoad', 'c200', 'pending')];
    feed.observe(snap(0, pending, { silent: ['alerts'] }));
    feed.observe(snap(10, pending, { silent: ['alerts'] }));
    feed.observe(snap(11, downs(5)));
    const quiet = feed.observe(snap(20, downs(5)));
    expect(quiet.events).toEqual([]);
    expect(quiet.notifications).toEqual([]);

    feed.observe(snap(21, downs(6)));
    const out = feed.observe(snap(25, downs(6)));
    expect(out.events.map((e) => [e.kind, e.host])).toEqual([['Firing', 'c006']]);
    expect(out.notifications.map((n) => n.title)).toEqual(['NodeDown firing']);
  });

  it('announces no job of their first answer, and the next one, without waiting for the alerts', () => {
    const feed = createFeed(CAPS);
    const old = job('a1', 'failed', false);
    feed.observe(snap(0, [], { silent: ['alerts', ...NO_JOBS] }));
    const first = feed.observe(snap(5, [], { actions: [old], silent: ['alerts'] }));
    expect(first.notifications).toEqual([]);
    const out = feed.observe(
      snap(6, [], { actions: [old, job('b2', 'success')], silent: ['alerts'] })
    );
    expect(out.notifications.map((n) => n.job)).toEqual(['b2']);
  });

  it('announces no job that comes with an answer 30 s after the alerts', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [], { silent: NO_JOBS }));
    // The alerts do not wait for the jobs.
    feed.observe(snap(1, downs(1), { silent: NO_JOBS }));
    const alone = feed.observe(snap(5, downs(1), { silent: NO_JOBS }));
    expect(alone.notifications.map((n) => n.kind)).toEqual(['alert']);
    const out = feed.observe(snap(30, downs(1), { actions: [job('a1', 'failed', false)] }));
    expect(out.notifications).toEqual(alone.notifications);
  });

  describe('with the jobs of two packs', () => {
    const slurm = (id: string, state: ActionJob['state']): ActionJob => ({
      ...job(id, state),
      pack: 'slurm',
    });

    it('announces no job of the first answer of each, whenever it comes', () => {
      const feed = createFeed(CAPS);
      const power = job('o1', 'success');
      feed.observe(snap(0, [], { actions: [power], silent: ['slurmJobs'] }));
      const old = [power, slurm('s1', 'success'), slurm('s2', 'failed')];
      const out = feed.observe(snap(60, [], { actions: old }));
      expect(out.notifications).toEqual([]);
    });

    it('announces the jobs of one while the other never answered', () => {
      const feed = createFeed(CAPS);
      feed.observe(snap(0, [], { silent: ['operationJobs'] }));
      const actions = [slurm('s1', 'success')];
      const out = feed.observe(snap(30, [], { actions, silent: ['operationJobs'] }));
      expect(out.notifications.map((n) => n.job)).toEqual(['s1']);
    });

    it('announces a job once, when its pack goes and comes back', () => {
      const feed = createFeed(CAPS);
      const actions = [slurm('s1', 'success')];
      feed.observe(snap(0, []));
      feed.observe(snap(1, [], { actions }));
      feed.observe(snap(2, [], { silent: ['slurmJobs'] }));
      expect(feed.observe(snap(3, [], { actions })).notifications).toHaveLength(1);
    });

    it("takes Supervision's, which no real site lists, with the first snapshot", () => {
      const feed = createFeed(CAPS);
      const probe = (id: string): ActionJob => ({ ...job(id, 'success'), pack: 'supervision' });
      feed.observe(snap(0, [], { actions: [probe('p1')], silent: NO_JOBS }));
      const actions = [probe('p1'), probe('p2')];
      const out = feed.observe(snap(1, [], { actions, silent: NO_JOBS }));
      expect(out.notifications.map((n) => n.job)).toEqual(['p2']);
    });
  });
});

describe('createFeed when an alert changes host', () => {
  // The machine that measures, until the inventory says that it is no host.
  const measured = alert('SlurmJobsPendingHigh', 'prometheus');
  const hostless: Alert = { ...measured, host: null };

  it('says nothing of an alert that stays the same', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [measured]));
    feed.observe(snap(1, [hostless]));
    const out = feed.observe(snap(10, [hostless]));
    expect(out.events).toEqual([]);
    expect(out.notifications).toEqual([]);
  });

  it('notifies once for an alert that loses its host during the group wait', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    feed.observe(snap(1, [measured]));
    feed.observe(snap(3, [hostless]));
    feed.observe(snap(5, [hostless]));
    const out = feed.observe(snap(20, [hostless]));
    expect(out.notifications).toHaveLength(1);
    expect(out.notifications[0]).toMatchObject({
      title: 'SlurmJobsPendingHigh firing',
      href: '/alerts',
    });
    expect(out.events.map((e) => [e.kind, e.host])).toEqual([['Firing', null]]);
  });

  it('counts each of the alerts that share a name and a host, when they lose it together', () => {
    const feed = createFeed(CAPS);
    const twins = [measured, { ...measured, fp: 'twin' }];
    feed.observe(snap(0, []));
    feed.observe(snap(1, twins));
    const out = feed.observe(
      snap(
        5,
        twins.map((a) => ({ ...a, host: null }))
      )
    );
    expect(out.notifications.map((n) => n.title)).toEqual([
      'SlurmJobsPendingHigh: 2 alerts, one notification',
    ]);
  });
});

describe('createFeed, for the machines outside the inventory', () => {
  const on = (instance: string): Alert => ({
    ...alert('TargetDown', instance),
    host: null,
    labels: { alertname: 'TargetDown', instance },
  });

  it('notifies the second one that fires while the first still does', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [on('sw1:9116')]));
    feed.observe(snap(1, [on('sw1:9116'), on('sw2:9116')]));
    const out = feed.observe(snap(5, [on('sw1:9116'), on('sw2:9116')]));
    expect(out.notifications.map((n) => [n.title, n.body])).toEqual([
      ['TargetDown firing', 'sw2:9116 is not answering'],
    ]);
  });

  it('writes one Resolved event for those that resolve together', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [on('sw1:9116'), on('sw2:9116')]));
    expect(feed.observe(snap(3, [])).events.map((e) => e.text)).toEqual(['TargetDown resolved']);
  });
});

describe('createFeed events', () => {
  it('writes one Firing event per group, when the group is notified', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    expect(feed.observe(snap(2, downs(5))).events).toEqual([]);
    const out = feed.observe(snap(7, downs(5)));
    expect(out.events).toHaveLength(1);
    expect(out.events[0]).toMatchObject({
      kind: 'Firing',
      src: 'alertmanager',
      host: null,
      user: 'alertmanager',
      ts: T0 + 7000,
    });
    expect(out.events[0].text).toContain('NodeDown × 5');
  });

  it('names an alert with no summary alone in its Firing event', () => {
    const feed = createFeed(CAPS);
    const bare: Alert = { ...alert('NodeDown', 'c001'), summary: '' };
    feed.observe(snap(0, []));
    feed.observe(snap(1, [bare]));
    expect(feed.observe(snap(5, [bare])).events[0].text).toBe('NodeDown');
  });

  it('writes a Resolved event when a firing alert goes away', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, [alert('NodeDown', 'c001')]));
    const out = feed.observe(snap(3, []));
    expect(out.events).toHaveLength(1);
    expect(out.events[0]).toMatchObject({
      kind: 'Resolved',
      src: 'alertmanager',
      host: 'c001',
      text: 'NodeDown resolved on c001',
      ts: T0 + 3000,
    });
    expect(feed.observe(snap(4, [])).events).toHaveLength(1);
  });

  it('merges them with the events of the snapshot, newest first, with the same ids from one read to the next', () => {
    const feed = createFeed(CAPS);
    const base: ClusterEvent = {
      id: 'supervision/c001/1',
      ts: T0 + 1000,
      host: 'c001',
      src: 'supervision',
      kind: 'Error',
      text: 'x',
      user: 'supervision',
    };
    feed.observe(snap(0, [alert('NodeDown', 'c001')], { events: [base] }));
    const a = feed.observe(snap(3, [], { events: [base] }));
    const b = feed.observe(snap(4, [], { events: [base] }));
    expect(a.events.map((e) => e.kind)).toEqual(['Resolved', 'Error']);
    expect(b.events.map((e) => e.id)).toEqual(a.events.map((e) => e.id));
    expect(new Set(b.events.map((e) => e.id)).size).toBe(2);
  });
});

describe('createFeed with alerts of the same key', () => {
  it('notifies once for a firing alert with a pending twin, however many reads follow', () => {
    const feed = createFeed(CAPS);
    const firing = alert('NodeFilesystemFull', 'c001');
    const twin = { ...alert('NodeFilesystemFull', 'c001', 'pending'), fp: 'labels' };
    feed.observe(snap(0, []));
    let out = feed.observe(snap(1, [firing, twin]));
    for (let t = 2; t <= 40; t++) out = feed.observe(snap(t, [firing, twin]));
    expect(out.notifications).toHaveLength(1);
    expect(out.events.filter((e) => e.kind === 'Firing')).toHaveLength(1);
  });
});

describe('createFeed note', () => {
  it('counts a read nobody sees: the next snapshot tells what it saw', () => {
    const seen = createFeed(CAPS);
    const noted = createFeed(CAPS);
    const reads = [
      snap(0, []),
      snap(1, [alert('NodeDown', 'c001')], { actions: [job('a', 'running')] }),
      snap(6, [alert('NodeDown', 'c001')], { actions: [job('a', 'success')] }),
      snap(7, []),
    ];
    for (const s of reads) {
      seen.observe(s);
      noted.note(s);
    }
    const last = snap(8, []);
    const out = noted.observe(last);
    expect(out).toEqual(seen.observe(last));
    expect(out.notifications).toHaveLength(2);
    expect(out.events.map((e) => e.kind)).toEqual(['Resolved', 'Firing']);
  });
});

describe('createFeed caps', () => {
  it('keeps its own events within the cap, not only the merged list', () => {
    const feed = createFeed({ events: 10, notifications: 40 });
    let out = feed.observe(snap(0, []));
    for (let i = 0; i < 100; i++) {
      feed.observe(snap(10 * (i + 1), [alert('NodeDown', 'c001')]));
      out = feed.observe(snap(10 * (i + 1) + 5, []));
    }
    expect(out.events).toHaveLength(10);
    expect(out.events[0].ts).toBeGreaterThan(out.events[9].ts);
  });

  it('keeps 400 events and 40 notifications over many flapping alerts', () => {
    const feed = createFeed(CAPS);
    let out = feed.observe(snap(0, []));
    for (let i = 0; i < 1000; i++) {
      const t = 10 * (i + 1);
      feed.observe(snap(t, [alert('NodeDown', 'c001')]));
      feed.observe(snap(t + 5, [alert('NodeDown', 'c001')]));
      out = feed.observe(snap(t + 6, []));
    }
    expect(out.events).toHaveLength(400);
    expect(out.notifications).toHaveLength(40);
  });
});
