import { describe, expect, it } from 'vitest';
import { asRuleAlert, readsAt } from './fixtures/snapshot';
import type {
  ActionJob,
  Alert,
  ClusterEvent,
  ReadFailure,
  ReadId,
  ReadState,
  Snapshot,
} from './model';
import { createFeed, forViewer, GROUP_WAIT_MS } from './feed';
import { fold } from './nodeset';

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
  labels: { alertname: name, host },
});

/** The address of an alert's detail. */
const detailOf = ({ fp }: Alert) => `/alerts?alert=${encodeURIComponent(fp)}`;

const job = (id: string, state: ActionJob['state'], ok = true): ActionJob => ({
  id,
  pack: 'operation',
  action: 'power off',
  hosts: ['c001', 'c002'],
  by: 'jdoe',
  reason: '',
  state,
  message: '',
  started: T0,
  ended: state === 'running' ? null : T0 + 1000,
  done: state === 'running' ? 0 : 2,
  results: { c001: { ok, detail: '' }, c002: { ok: true, detail: '' } },
});

const TILE = { text: '', asOf: T0, refresh: 10, failure: null };
const SOURCES: Snapshot['sources'] = {
  supervision: TILE,
  operation: TILE,
  slurm: TILE,
  alertmanager: TILE,
  prometheus: TILE,
  loki: TILE,
};

type Silent = 'inventory' | 'alerts' | 'operationJobs' | 'slurmJobs';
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
    bbui: null,
    sources: SOURCES,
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
      count: 32,
      href: '/alerts?q=NodeDown&rack=r01',
    });
    expect(feed.observe(snap(30, downs(32))).notifications).toHaveLength(1);
  });

  it('links a group to the alerts of its name, on their rack when they share one', () => {
    const on = (rack: (i: number) => string) => downs(3).map((a, i) => ({ ...a, rack: rack(i) }));
    const hrefOf = (alerts: Alert[]) => {
      const feed = createFeed(CAPS);
      feed.observe(snap(0, []));
      feed.observe(snap(1, alerts));
      return feed.observe(snap(5, alerts)).notifications[0]!.href;
    };
    expect(hrefOf(on(() => 'r05'))).toBe('/alerts?q=NodeDown&rack=r05');
    expect(hrefOf(on((i) => `r0${i}`))).toBe('/alerts?q=NodeDown');
  });

  it('names the alert of a group of one, and links to its detail', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    feed.observe(snap(1, downs(1)));
    const [n] = feed.observe(snap(5, downs(1))).notifications;
    expect(n).toMatchObject({
      title: 'NodeDown firing',
      body: 'c001 is not answering',
      count: 1,
      href: detailOf(downs(1)[0]!),
    });
  });

  it.each([
    ['rack1', 'Grouped by Alertmanager (rack="rack1")'],
    [undefined, 'Grouped by Alertmanager'],
  ])('lists no host for a group that has none, label rack %s', (rack, body) => {
    const feed = createFeed(CAPS);
    const group = downs(2).map((a): Alert => {
      const labels = { ...a.labels, ...(rack !== undefined && { rack }) };
      return { ...a, host: null, rack: rack && '1', labels };
    });
    feed.observe(snap(0, []));
    feed.observe(snap(1, group));
    const out = feed.observe(snap(5, group));
    expect(out.notifications[0].body).toBe(body);
    expect(out.events[0].text).toBe('NodeDown × 2, one notification');
  });

  it('names no rack for a group on several', () => {
    const feed = createFeed(CAPS);
    const group = downs(2).map((a, i): Alert => ({
      ...a,
      labels: { ...a.labels, rack: `r0${i}` },
    }));
    feed.observe(snap(0, []));
    feed.observe(snap(1, group));
    expect(feed.observe(snap(5, group)).notifications[0].body).toBe(
      'Grouped by Alertmanager: c[001-002]'
    );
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
    expect(out.notifications[0]?.job?.id).toBe('b2');
    expect(out.notifications[0]?.body).not.toContain('b2');
  });

  /** What the bell says of a job on `hosts` that ends with these results. */
  const bodyOf = (hosts: string[], results: ActionJob['results']) => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    const ended: ActionJob = { ...job('b2', 'failed'), hosts, results };
    return feed.observe(snap(1, [], { actions: [ended] })).notifications[0]?.body;
  };

  it('gives how many nodes failed before their names, and of one node the name alone', () => {
    const odd = Array.from({ length: 147 }, (_, i) => `c${2 * i + 101}`);
    const results = (failed: number) =>
      Object.fromEntries(odd.map((h, i) => [h, { ok: i >= failed, detail: '' }]));
    expect(bodyOf(odd, results(44))).toBe(`44 of 147 nodes failed: ${fold(odd.slice(0, 44))}`);
    expect(bodyOf(odd, results(147))).toBe(`all 147 nodes failed: ${fold(odd)}`);
    expect(bodyOf(['c017'], { c017: { ok: false, detail: 'no' } })).toBe('failed on c017');
    expect(bodyOf(['c017'], { c017: { ok: true, detail: '' } })).toBe('c017');
  });

  it('says that a job ended with no result, never "failed on" and nothing', () => {
    expect(bodyOf(['c001', 'c002'], {})).toBe('no result for the 2 nodes');
    expect(bodyOf(['c017'], {})).toBe('no result for c017');
  });

  it('keeps the result of a job that its pack no longer lists', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    const failed = job('b2', 'failed', false);
    feed.observe(snap(1, [], { actions: [failed] }));
    const out = feed.observe(snap(2, [], { actions: [] }));
    expect(out.notifications[0]?.job).toEqual(failed);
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
      body: '2 nodes done: c[001-002]',
      job: { id: 'b2' },
    });
    expect(
      feed.observe(snap(2, [], { actions: [job('a1', 'success'), job('b2', 'success')] }))
        .notifications
    ).toHaveLength(1);
    const failed = feed.observe(snap(3, [], { actions: [job('c3', 'failed', false)] }));
    expect(failed.notifications[0]).toMatchObject({
      tone: 'err',
      title: 'Operation: Power off failed',
      body: '1 of 2 nodes failed: c001',
      job: { id: 'c3' },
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
    expect(out.notifications.map((n) => n.job?.id)).toEqual(['b2']);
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
      expect(out.notifications.map((n) => n.job?.id)).toEqual(['s1']);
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
      expect(out.notifications.map((n) => n.job?.id)).toEqual(['p2']);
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
      href: detailOf(hostless),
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

describe('createFeed before the host list answers', () => {
  it('links to the alert all the same', () => {
    const feed = createFeed(CAPS);
    const early: Silent[] = [...NO_JOBS, 'inventory'];
    const [a, b] = [alert('NodeDown', 'c001'), alert('NodeBMCUnreachable', 'c001')];
    feed.observe(snap(0, [], { silent: early }));
    feed.observe(snap(1, [a], { silent: early }));
    const first = feed.observe(snap(5, [a], { silent: early }));
    expect(first.notifications.map((n) => n.href)).toEqual([detailOf(a)]);
    feed.observe(snap(6, [a, b]));
    const next = feed.observe(snap(10, [a, b]));
    expect(next.notifications.map((n) => n.href)).toEqual([detailOf(b), detailOf(a)]);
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
    expect(feed.observe(snap(3, [])).events.map((e) => e.text)).toEqual([
      'TargetDown resolved on sw1:9116, sw2:9116',
    ]);
  });

  it('names each by its instance, once, after the hosts', () => {
    const feed = createFeed(CAPS);
    const alerts = [on('mg1:9100'), alert('TargetDown', 'c017'), on('mg1:9100')];
    feed.observe(snap(0, []));
    feed.observe(snap(1, [on('mg1:9100')]));
    const [one] = feed.observe(snap(5, [on('mg1:9100')])).events;
    expect(one).toMatchObject({
      host: null,
      text: 'TargetDown on mg1:9100: mg1:9100 is not answering',
    });
    expect(feed.observe(snap(6, [])).events[0]!.text).toBe('TargetDown resolved on mg1:9100');
    feed.observe(snap(10, alerts));
    const [fired] = feed.observe(snap(14, alerts)).events;
    expect(fired!.text).toBe('TargetDown × 3 on c017, mg1:9100, one notification');
    const [resolved] = feed.observe(snap(20, [])).events;
    expect(resolved!.text).toBe('TargetDown resolved on c017, mg1:9100');
  });

  it('names none for an alert with no instance', () => {
    const feed = createFeed(CAPS);
    const bare = { ...on(''), labels: { alertname: 'TargetDown' } };
    feed.observe(snap(0, [bare]));
    expect(feed.observe(snap(1, [])).events[0]!.text).toBe('TargetDown resolved');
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

  describe('keeps the audit lines apart', () => {
    const one = (id: string, ts: number): ClusterEvent => ({
      ...{ id, ts, host: 'c001', src: 'supervision', kind: 'Error', text: id, user: 'jdoe' },
    });
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i): ClusterEvent => ({
        ...one(`line ${i}`, T0 - i),
        kind: 'AUDIT',
        audit: { action: 'note', accepted: true, hosts: ['c001'], message: '', jobId: null },
      }));
    const seen = (events: ClusterEvent[], over: Partial<Snapshot> = {}) =>
      createFeed(CAPS).observe({ ...snap(0, [], { events }), auditCut: false, ...over });

    it('beside 400 newer events', () => {
      const newer = Array.from({ length: 401 }, (_, i) => one(`error ${i}`, T0 + 401 - i));
      const { events, auditCut } = seen([...newer, ...lines(488)]);
      expect(events).toHaveLength(888);
      expect(events.at(-1)!.id).toBe('line 487');
      expect(auditCut).toBe(false);
    });

    it('up to the 1000 newest, and says that some are left out', () => {
      const { events, auditCut } = seen(lines(1200));
      expect(events).toHaveLength(1000);
      expect(events.at(-1)!.id).toBe('line 999');
      expect(auditCut).toBe(true);
    });

    it('and says what Loki left out', () => {
      expect(seen(lines(3), { auditCut: true }).auditCut).toBe(true);
    });
  });
});

/**
 * A live site: Alertmanager and Prometheus are read apart. `firing` is what Prometheus says fires
 * in its answer of `promAt`, which is by default that of `t`.
 */
const site = (t: number, alerts: Alert[], firing: Alert[], promAt: number | null = t) => {
  const s = snap(t, alerts);
  s.reads.pending = { asOf: promAt === null ? null : T0 + promAt * 1000, failure: null };
  return { ...s, ruleAlerts: firing.map(asRuleAlert) };
};

describe('createFeed when Alertmanager restarts', () => {
  // The three answers seen in the lab: 26 alerts, 9 of them, then 21.
  const before = [
    ...downs(20),
    ...['c101', 'c102', 'c103'].map((host) => alert('DemoGPUXidError', host)),
    ...['c111', 'c112', 'c113'].map((host) => alert('DemoHostDown', host)),
  ];
  const said = ({ events, notifications }: Snapshot) => ({
    events: events.map((e) => e.text),
    notifications: notifications.map((n) => n.title),
  });
  const NOTHING = { events: [], notifications: [] };

  it('tells of none of the alerts that Prometheus still fires', () => {
    const feed = createFeed(CAPS);
    const back = before.slice(5);
    expect(before).toHaveLength(26);
    expect(back).toHaveLength(21);
    feed.observe(site(0, before, before));
    expect(said(feed.observe(site(10, before.slice(0, 9), before)))).toEqual(NOTHING);
    expect(said(feed.observe(site(20, back, before)))).toEqual(NOTHING);
    expect(said(feed.observe(site(30, before, before)))).toEqual(NOTHING);
    expect(said(feed.observe(site(40, before, before)))).toEqual(NOTHING);
  });

  it('tells of none when they come back before Prometheus is read again', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, before, before));
    // A tab in the background: Prometheus answered last before the restart.
    for (const [t, alerts] of [
      [10, before.slice(0, 9)],
      [20, before.slice(5)],
      [30, before],
      [200, before],
    ] as const) {
      expect(said(feed.observe(site(t, alerts, before, 0)))).toEqual(NOTHING);
    }
  });

  it('knows an alert again whose start time is another one, but before it was last seen', () => {
    const feed = createFeed(CAPS);
    const [a] = downs(1);
    // Prometheus restarted too, earlier: Alertmanager had kept the first start time.
    const later = { ...a, since: T0 + 50_000 };
    feed.observe(site(100, [a], [a]));
    feed.observe(site(110, [], [a], 100));
    expect(said(feed.observe(site(120, [later], [a], 100)))).toEqual(NOTHING);
    expect(said(feed.observe(site(130, [later], [a], 100)))).toEqual(NOTHING);
  });

  it('writes that one of them resolved as soon as Prometheus fires it no more', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, before, before));
    feed.observe(site(10, [], before));
    const out = feed.observe(site(25, before.slice(1), before.slice(1)));
    expect(said(out)).toEqual({ events: ['NodeDown resolved on c001'], notifications: [] });
  });

  it('notifies an alert that had just fired, and tells it once', () => {
    const feed = createFeed(CAPS);
    const [a] = downs(1);
    feed.observe(site(0, [], []));
    feed.observe(site(1, [a], [a]));
    // The wait of the group ends while Alertmanager is empty.
    expect(said(feed.observe(site(5, [], [a]))).notifications).toEqual(['NodeDown firing']);
    expect(said(feed.observe(site(15, [a], [a]))).notifications).toHaveLength(1);
    expect(said(feed.observe(site(25, [a], [a]))).notifications).toHaveLength(1);
  });
});

describe('createFeed when an inhibited alert comes back from a restart before its inhibitor', () => {
  const down = alert('NodeDown', 'c001');
  const bmc = alert('NodeBMCUnreachable', 'c001');
  const held: Alert = { ...bmc, state: 'inhibited', inhibitedBy: [down.fp] };
  const both = [down, bmc];
  const titles = (s: Snapshot) => s.notifications.map((n) => n.title);

  it.each([
    ['firing', down],
    ['silenced', { ...down, state: 'silenced' as const }],
    ['inhibited too', { ...down, state: 'inhibited' as const, inhibitedBy: ['other'] }],
  ])('says nothing, its inhibitor %s', (_, inhibitor) => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [inhibitor, held], both));
    feed.observe(site(10, [], both));
    feed.observe(site(20, [bmc], both));
    feed.observe(site(30, [bmc], both));
    feed.observe(site(40, [inhibitor, held], both));
    const out = feed.observe(site(50, [inhibitor, held], both));
    expect(out.events).toEqual([]);
    expect(out.notifications).toEqual([]);
  });

  it('says nothing when both were silenced, and the silence of the first is over', () => {
    const feed = createFeed(CAPS);
    const silenced: Alert = { ...held, state: 'silenced', silencedBy: ['s1'] };
    feed.observe(site(0, [down, silenced], both));
    feed.observe(site(10, [bmc], both));
    expect(feed.observe(site(20, [bmc], both)).notifications).toEqual([]);
  });

  it('notifies it once its inhibitor is known to have resolved', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [down, held], both));
    // Prometheus has not said yet whether the inhibitor still fires.
    feed.observe(site(10, [bmc], both, 5));
    expect(titles(feed.observe(site(15, [bmc], both, 5)))).toEqual([]);
    feed.observe(site(20, [bmc], [bmc]));
    expect(titles(feed.observe(site(30, [bmc], [bmc])))).toEqual(['NodeBMCUnreachable firing']);
  });

  it.each<[string, [number, Alert[]][]]>([
    [
      'though the restart fell between two answers',
      [
        [10, [bmc]],
        [50, [bmc]],
        [90, [bmc]],
      ],
    ],
    [
      'though Alertmanager restarts twice',
      [
        [10, []],
        [20, [bmc]],
        [30, []],
        [130, []],
        [140, [bmc]],
        [150, [bmc]],
      ],
    ],
  ])('says nothing while Prometheus still fires the inhibitor, %s', (_, answers) => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [down, held], both));
    for (const [t, alerts] of answers) feed.observe(site(t, alerts, both));
    feed.observe(site(160, [down, held], both));
    expect(feed.observe(site(170, [down, held], both)).events).toEqual([]);
  });

  it.each<[string, Alert[], number]>([
    // A tab in the background, whose last answer of Prometheus still has the inhibitor.
    ['Prometheus is not read', both, 0],
    ['Prometheus never had it', [bmc], 40],
  ])('notifies it within 30 s when its inhibitor resolves and %s', (_, firing, promAt) => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [down, held], firing, 0));
    feed.observe(site(10, [bmc], firing, promAt));
    expect(titles(feed.observe(site(39, [bmc], firing, promAt)))).toEqual([]);
    feed.observe(site(40, [bmc], firing, promAt));
    expect(titles(feed.observe(site(44, [bmc], firing, promAt)))).toEqual([
      'NodeBMCUnreachable firing',
    ]);
  });

  it('waits two minutes for the inhibitor when both were gone and Prometheus is not read', () => {
    const feed = createFeed(CAPS);
    const read = (t: number, alerts: Alert[]) => feed.observe(site(t, alerts, both, 0));
    read(0, [down, held]);
    read(10, []);
    read(20, [bmc]);
    read(100, [bmc]);
    expect(titles(read(110, [bmc]))).toEqual([]);
    read(130, [bmc]);
    expect(titles(read(140, [bmc]))).toEqual(['NodeBMCUnreachable firing']);
  });

  it('writes Resolved for one told before, which resolves while its inhibitor is awaited', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [], []));
    feed.observe(site(5, [bmc], [bmc]));
    feed.observe(site(10, [bmc], [bmc]));
    feed.observe(site(20, [down, held], both));
    feed.observe(site(30, [bmc], both, 25));
    feed.observe(site(40, [], both, 25));
    const out = feed.observe(site(50, [], []));
    const ofBmc = out.events.filter((e) => e.text.startsWith(bmc.name));
    expect(ofBmc.map((e) => [e.text, e.ts])).toEqual([
      ['NodeBMCUnreachable resolved on c001', T0 + 40_000],
      ['NodeBMCUnreachable: c001 is not answering', T0 + 10_000],
    ]);
  });

  it('notifies it two minutes after it came back when its inhibitor never does', () => {
    const feed = createFeed(CAPS);
    // Prometheus fires both all along: Alertmanager alone does not have the first.
    feed.observe(site(0, [down, held], both));
    feed.observe(site(10, [], both));
    feed.observe(site(100, [bmc], both));
    feed.observe(site(219, [bmc], both));
    expect(titles(feed.observe(site(220, [bmc], both)))).toEqual([]);
    expect(titles(feed.observe(site(228, [bmc], both)))).toEqual(['NodeBMCUnreachable firing']);
    // And once.
    feed.observe(site(240, [bmc], both));
    expect(titles(feed.observe(site(400, [bmc], both)))).toHaveLength(1);
  });

  it.each<[string, Alert]>([
    ['an inhibition ends, its inhibitor still there', held],
    ['a silence ends', { ...bmc, state: 'silenced', silencedBy: ['s1'], inhibitedBy: [] }],
  ])('notifies it as before when %s', (_, before) => {
    const feed = createFeed(CAPS);
    const other = alert('NodeDown', 'c002');
    feed.observe(site(0, [down, other, before], [...both, other]));
    // Another alert is awaited: it holds nothing.
    feed.observe(site(10, [down, bmc], [...both, other]));
    const out = feed.observe(site(20, [down, bmc], [...both, other]));
    expect(titles(out)).toEqual(['NodeBMCUnreachable firing']);
  });

  it('notifies it when its silence ended during the restart', () => {
    const feed = createFeed(CAPS);
    const silenced: Alert = { ...bmc, state: 'silenced', silencedBy: ['s1'], inhibitedBy: [] };
    feed.observe(site(5, [silenced], [bmc]));
    feed.observe(site(10, [], [bmc]));
    feed.observe(site(20, [bmc], [bmc]));
    expect(titles(feed.observe(site(30, [bmc], [bmc])))).toEqual(['NodeBMCUnreachable firing']);
  });
});

describe('createFeed on a page opened while Alertmanager restarts', () => {
  // They fired at T0, and the page opens 100 s later.
  const [a, b] = downs(2);
  const both = [a, b];
  const NOTHING = { events: [], notifications: [] };
  const said = ({ events, notifications }: Snapshot) => ({ events, notifications });

  it('says nothing of the alerts that Prometheus fired already', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(100, [], both));
    feed.observe(site(110, [a], both));
    expect(said(feed.observe(site(120, [a], both)))).toEqual(NOTHING);
    // A slow group of rules: no limit while Prometheus knows.
    feed.observe(site(400, both, both));
    expect(said(feed.observe(site(410, both, both)))).toEqual(NOTHING);
  });

  it('says nothing of them when Prometheus answers after Alertmanager', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(100, [], [], null));
    feed.observe(site(101, [], both));
    feed.observe(site(110, both, both));
    expect(said(feed.observe(site(120, both, both)))).toEqual(NOTHING);
  });

  it('writes that one of them resolved', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(100, [], both));
    feed.observe(site(110, both, both));
    const out = feed.observe(site(120, [b], [b]));
    expect(out.events.map((e) => e.text)).toEqual(['NodeDown resolved on c001']);
  });

  it('notifies an alert that fires after it opened', () => {
    const feed = createFeed(CAPS);
    const later = { ...alert('NodeDown', 'c050'), since: T0 + 105_000 };
    feed.observe(site(100, [], both));
    feed.observe(site(110, [a, later], [...both, later]));
    const out = feed.observe(site(120, [a, later], [...both, later]));
    expect(out.notifications.map((n) => n.title)).toEqual(['NodeDown firing']);
    expect(out.notifications[0].href).toBe(detailOf(later));
  });

  it('notifies one that Prometheus did not fire when the page opened', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(100, [], []));
    // Its clock is behind the one of the site.
    feed.observe(site(110, [a], [a]));
    expect(feed.observe(site(120, [a], [a])).notifications).toHaveLength(1);
  });

  it('notifies them when Prometheus has never answered: nothing tells them from new ones', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(100, [], [], null));
    feed.observe(site(110, [a], [], null));
    expect(feed.observe(site(120, [a], [], null)).notifications).toHaveLength(1);
  });

  it.each(['silenced', 'inhibited'] as const)(
    'notifies one that was %s, once released',
    (state) => {
      const feed = createFeed(CAPS);
      const hidden: Alert = { ...a, state };
      feed.observe(site(100, [hidden], both));
      feed.observe(site(110, [a], both));
      expect(feed.observe(site(120, [a], both)).notifications).toHaveLength(1);
    }
  );

  it('notifies one that was silenced at first, back without its silence after two minutes', () => {
    const feed = createFeed(CAPS);
    // A tab in the background.
    const read = (t: number, alerts: Alert[]) => feed.observe(site(t, alerts, [a], 100));
    read(100, [{ ...a, state: 'silenced' }]);
    read(110, []);
    read(240, []);
    read(250, [a]);
    expect(read(260, [a]).notifications).toHaveLength(1);
  });

  it('notifies one that came back before its inhibitor, once that one resolves', () => {
    const feed = createFeed(CAPS);
    const bmc = alert('NodeBMCUnreachable', 'c001');
    const held: Alert = { ...bmc, state: 'inhibited', inhibitedBy: [a.fp] };
    feed.observe(site(100, [], [a, bmc]));
    feed.observe(site(110, [bmc], [a, bmc]));
    expect(said(feed.observe(site(120, [a, held], [a, bmc])))).toEqual(NOTHING);
    feed.observe(site(130, [bmc], [bmc]));
    const out = feed.observe(site(140, [bmc], [bmc]));
    expect(out.notifications.map((n) => n.title)).toEqual(['NodeBMCUnreachable firing']);
  });
});

describe('createFeed when an alert resolves on a live site', () => {
  const [a] = downs(1);
  const again = { ...a, since: T0 + 18_000 };
  const kinds = (s: Snapshot) => s.events.map((e) => e.kind);

  it('waits for an answer of Prometheus later than that of Alertmanager', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [a], [a]));
    // The answer of Prometheus is of before: it still has the alert.
    expect(kinds(feed.observe(site(10, [], [a], 5)))).toEqual([]);
    const out = feed.observe(site(20, [], [], 20));
    expect(kinds(out)).toEqual(['Resolved']);
    // Dated of when it left, not of when it was known.
    expect(out.events[0].ts).toBe(T0 + 10_000);
    expect(kinds(feed.observe(site(30, [], [], 20)))).toEqual(['Resolved']);
  });

  it('notifies it when it fires again', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [a], [a]));
    feed.observe(site(10, [], []));
    feed.observe(site(20, [again], [again]));
    const out = feed.observe(site(30, [again], [again]));
    expect(kinds(out)).toEqual(['Firing', 'Resolved']);
    expect(out.notifications).toHaveLength(1);
  });

  it('notifies it when it fires again before Prometheus is read', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [a], [a]));
    feed.observe(site(10, [], [a], 5));
    // It started after it was last seen firing: it did resolve in between.
    expect(kinds(feed.observe(site(20, [again], [a], 5)))).toEqual(['Resolved']);
    const out = feed.observe(site(30, [again], [a], 5));
    expect(kinds(out)).toEqual(['Firing', 'Resolved']);
    expect(out.notifications).toHaveLength(1);
  });

  it.each([
    ['has never answered', null, []],
    ['answers no more', 10, [a]],
  ])('waits two minutes when Prometheus %s', (_, promAt, firing) => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [a], firing, promAt));
    feed.observe(site(10, [], firing, promAt));
    expect(kinds(feed.observe(site(129, [], firing, promAt)))).toEqual([]);
    const out = feed.observe(site(130, [], firing, promAt));
    expect(kinds(out)).toEqual(['Resolved']);
    expect(out.events[0].ts).toBe(T0 + 10_000);
  });

  it('never dates Resolved before the Firing event it follows', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [], []));
    feed.observe(site(10, [a], [a]));
    // Nothing was published at the end of the wait: a tab in the background.
    const late = site(20, [], [a], 5);
    feed.observe({ ...late, now: T0 + 20_500 });
    const out = feed.observe(site(35, [], []));
    expect(out.events.map((e) => [e.kind, e.ts])).toEqual([
      ['Resolved', T0 + 20_500],
      ['Firing', T0 + 20_500],
    ]);
  });

  it('keeps the time it left when another host of the name was told of since', () => {
    const feed = createFeed(CAPS);
    const other = { ...alert('NodeDown', 'c050'), since: T0 + 9_000 };
    feed.observe(site(0, [a], [a]));
    feed.observe(site(10, [other], [a], 5));
    feed.observe(site(15, [other], [a], 5));
    const out = feed.observe(site(20, [other], [other]));
    expect(out.events.map((e) => [e.text, e.ts])).toEqual([
      ['NodeDown: c050 is not answering', T0 + 15_000],
      ['NodeDown resolved on c001', T0 + 10_000],
    ]);
  });

  it('reads Prometheus again when both answers change at the same time', () => {
    // The demo: a step of the Director changes the world without its clock.
    const feed = createFeed(CAPS);
    feed.observe(site(0, [], []));
    feed.observe(site(10, [a], [a]));
    expect(kinds(feed.observe(site(10, [], [])))).toEqual(['Resolved']);
  });

  it('says once that several resolved, whenever each was known to', () => {
    const feed = createFeed(CAPS);
    const three = downs(3);
    feed.observe(site(0, three, three));
    feed.observe(site(10, [three[2]], three, 5));
    const out = feed.observe(site(20, [], [], 20));
    expect(out.events.map((e) => [e.text, e.ts])).toEqual([
      ['NodeDown resolved on c003', T0 + 20_000],
      ['NodeDown resolved on c[001-002]', T0 + 10_000],
    ]);
  });
});

describe('createFeed, for an alert that Prometheus never gave', () => {
  // From another Prometheus, the rules of Loki or amtool; or its labels are rewritten on the way.
  const [a] = downs(1);
  const foreign: Alert = {
    ...a,
    fp: 'foreign',
    name: 'BackupLate',
    host: null,
    labels: { alertname: 'BackupLate' },
  };

  it('waits two minutes, whatever Prometheus answers', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [foreign, a], [a]));
    expect(feed.observe(site(10, [a], [a])).events).toEqual([]);
    expect(feed.observe(site(129, [a], [a])).events).toEqual([]);
    const out = feed.observe(site(130, [a], [a]));
    expect(out.events.map((e) => [e.text, e.ts])).toEqual([['BackupLate resolved', T0 + 10_000]]);
  });

  it('says nothing when it comes back before', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [foreign, a], [a]));
    feed.observe(site(10, [], [a]));
    for (const t of [40, 50, 200]) {
      const out = feed.observe(site(t, [foreign, a], [a]));
      expect(out.events).toEqual([]);
      expect(out.notifications).toEqual([]);
    }
  });
});

describe('createFeed, for two sensors of one host', () => {
  const sensor = (name: string): Alert => ({
    ...alert('SensorHot', 'c001'),
    fp: name,
    labels: { alertname: 'SensorHot', host: 'c001', sensor: name },
  });
  const [one, two] = [sensor('CPU1'), sensor('CPU2')];

  it('writes Resolved once, when the last of them has resolved', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [one, two], [one, two]));
    expect(feed.observe(site(10, [two], [two])).events).toEqual([]);
    expect(feed.observe(site(20, [two], [two])).events).toEqual([]);
    const out = feed.observe(site(30, [], []));
    expect(out.events.map((e) => e.text)).toEqual(['SensorHot resolved on c001']);
  });

  it('writes Resolved for one when the site ignores the other, which still fires', () => {
    const feed = createFeed(CAPS);
    const read = (t: number, alerts: Alert[], firing: Alert[]) => {
      const s = site(t, alerts, firing);
      const ruleAlerts = s.ruleAlerts.map((r) => ({ ...r, ignored: r.labels.sensor === 'CPU2' }));
      return feed.observe({ ...s, ruleAlerts });
    };
    read(0, [one], [one, two]);
    expect(read(10, [], [two]).events.map((e) => e.kind)).toEqual(['Resolved']);
  });

  it.each(['firing', 'silenced', 'pending'] as const)(
    'says nothing when the other comes back first from a restart, %s',
    (state) => {
      const feed = createFeed(CAPS);
      const other: Alert = { ...two, state };
      const firing = state === 'pending' ? [one] : [one, two];
      feed.observe(site(0, [one, other], firing));
      feed.observe(site(10, [], firing));
      feed.observe(site(20, [other], firing));
      feed.observe(site(30, [one, other], firing));
      const out = feed.observe(site(40, [one, other], firing));
      expect(out.events).toEqual([]);
      expect(out.notifications).toEqual([]);
    }
  );

  it('tells of a second one that fires after the first resolved', () => {
    const feed = createFeed(CAPS);
    const second = { ...two, since: T0 + 18_000 };
    feed.observe(site(0, [one], [one]));
    feed.observe(site(10, [], [one], 5));
    feed.observe(site(20, [second], [second]));
    const out = feed.observe(site(30, [second], [second]));
    expect(out.events.map((e) => [e.kind, e.ts])).toEqual([
      ['Firing', T0 + 30_000],
      ['Resolved', T0 + 10_000],
    ]);
    expect(out.notifications).toHaveLength(1);
  });

  it('tells of it too when the first is only known later to have resolved', () => {
    const feed = createFeed(CAPS);
    const second = { ...two, since: T0 + 18_000 };
    feed.observe(site(0, [one], [one]));
    feed.observe(site(10, [], [one], 5));
    expect(feed.observe(site(20, [second], [one], 5)).events).toEqual([]);
    feed.observe(site(35, [second], [second]));
    const out = feed.observe(site(45, [second], [second]));
    expect(out.events.map((e) => [e.kind, e.ts])).toEqual([
      ['Firing', T0 + 45_000],
      ['Resolved', T0 + 10_000],
    ]);
    expect(feed.observe(site(60, [second], [second])).notifications).toHaveLength(1);
  });

  it('tells once of one that comes back while the second is awaited', () => {
    const feed = createFeed(CAPS);
    // A tab in the background: Prometheus is not read.
    const read = (t: number, alerts: Alert[]) => feed.observe(site(t, alerts, [one], 0));
    const second = { ...two, since: T0 + 12_000 };
    const again = { ...one, since: T0 + 35_000 };
    read(0, [one]);
    read(10, []);
    read(20, [second]);
    read(30, []);
    read(40, [again]);
    expect(read(50, [again]).notifications).toHaveLength(1);
    read(150, [again]);
    expect(read(160, [again]).notifications).toHaveLength(1);
  });

  it('says nothing of a second one that fires as the first resolves', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [one], [one]));
    feed.observe(site(10, [two], [two]));
    expect(feed.observe(site(20, [two], [two])).events).toEqual([]);
  });

  it('says nothing when Alertmanager restarts after one of them resolved', () => {
    const feed = createFeed(CAPS);
    feed.observe(site(0, [one, two], [one, two]));
    feed.observe(site(10, [], [two]));
    feed.observe(site(20, [two], [two]));
    const out = feed.observe(site(30, [two], [two]));
    expect(out.events).toEqual([]);
    expect(out.notifications).toEqual([]);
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

describe('createFeed on BBUI itself', () => {
  const MIN = 60;
  type Of = Pick<Snapshot, 'bbui'> & { reads?: Snapshot['reads'] };
  function page() {
    const feed = createFeed(CAPS);
    let before = new Set<string>();
    return (t: number, over: Partial<Of> = {}) => {
      const seen = feed.observe({ ...snap(t, []), ...over });
      const lines = seen.notifications.filter((n) => !before.has(n.id));
      before = new Set(seen.notifications.map((n) => n.id));
      return lines;
    };
  }
  /** Silent since `since`, and asked for the last time at `failedAt`, in seconds from the start. */
  const out = (since: number, failedAt: number, onlyErrors = false): Of => ({
    bbui: { since: T0 + since * 1000, failedAt: T0 + failedAt * 1000, onlyErrors },
  });
  const wordsOf = (lines: ReturnType<ReturnType<typeof page>>) =>
    lines.map((n) => [n.title, n.body]);

  it('says once that it does not answer, then that it answers again and after how long', () => {
    const at = page();
    at(0);
    expect(at(15, out(0, 15))).toEqual([
      {
        id: expect.any(String),
        ts: T0 + 15_000,
        kind: 'bbui',
        tone: 'err',
        title: 'BBUI does not answer',
        body: 'The page shows what it read before.',
        job: null,
        service: null,
        count: 0,
        href: null,
      },
    ]);
    expect(at(5 * MIN - 5, out(0, 5 * MIN - 5))).toEqual([]);
    expect(at(5 * MIN)).toEqual([
      expect.objectContaining({
        kind: 'bbui',
        tone: 'ok',
        title: 'BBUI answers again',
        body: 'After 5 minutes without an answer.',
        service: null,
        href: null,
      }),
    ]);
    expect(at(6 * MIN)).toEqual([]);
  });

  it('says when it answers with errors alone', () => {
    const at = page();
    at(0);
    expect(wordsOf(at(15, out(0, 15, true)))).toEqual([
      ['BBUI gives only errors', 'The page shows what it read before.'],
    ]);
    at(5 * MIN - 5, out(0, 5 * MIN - 5, true));
    expect(wordsOf(at(5 * MIN))).toEqual([['BBUI answers again', 'After 5 minutes of errors.']]);
  });

  it('does not count the time when nobody asked', () => {
    const at = page();
    at(0);
    at(15, out(0, 2 * MIN));
    expect(wordsOf(at(60 * MIN))).toEqual([
      ['BBUI answers again', 'After at least 2 minutes without an answer.'],
    ]);
  });

  it('says nothing of one that has given no data yet, nor of its return', () => {
    const at = page();
    const reads = readsAt(null);
    at(0, { reads });
    expect(at(15, { ...out(0, 15), reads })).toEqual([]);
    expect(at(30, { reads })).toEqual([]);
    expect(at(45)).toEqual([]);
  });

  it('is for a viewer too', () => {
    const at = page();
    at(0);
    const [line] = at(15, out(0, 15));
    expect(forViewer(line!)).toBe(line);
  });
});

describe('createFeed on the services', () => {
  const MIN = 60;
  /** A read that gives nothing since `since`, in seconds from the start, for the `count`th time. */
  const fails = (since: number, count = 2, over: Partial<ReadFailure> = {}): ReadState => ({
    asOf: T0 + since * 1000,
    failure: {
      kind: 'down',
      message: 'It does not answer.',
      since: T0 + since * 1000,
      count,
      refusedLogin: false,
      ...over,
    },
  });
  const never = (state: ReadState): ReadState => ({ ...state, asOf: null });
  type Reads = Partial<Record<ReadId, ReadState>>;

  /** A site that is read again and again: `at` gives the new lines, the newest first. */
  function site() {
    const feed = createFeed(CAPS);
    let before = new Set<string>();
    const at = (t: number, reads: Reads = {}) => {
      const s = snap(t, []);
      const seen = feed.observe({ ...s, reads: { ...s.reads, ...reads } });
      const lines = seen.notifications.filter((n) => !before.has(n.id));
      before = new Set(seen.notifications.map((n) => n.id));
      return lines;
    };
    return { at, words: (...of: Parameters<typeof at>) => at(...of).map((n) => [n.title, n.body]) };
  }
  const PROMETHEUS_DOWN = [
    'Prometheus does not answer',
    'No charts, no CPU and GPU numbers, and no new alert can fire.',
  ];

  it('says at the second read in a row that fails that a service does not answer, once', () => {
    const { at } = site();
    expect(at(0)).toEqual([]);
    expect(at(15, { pending: fails(0, 1) })).toEqual([]);
    expect(at(30, { pending: fails(0, 2) })).toEqual([
      {
        id: expect.any(String),
        ts: T0 + 30_000,
        kind: 'service',
        tone: 'err',
        title: PROMETHEUS_DOWN[0],
        body: PROMETHEUS_DOWN[1],
        job: null,
        service: { ids: ['prometheus'], state: 'silent' },
        count: 0,
        href: '/',
      },
    ]);
    expect(at(45, { pending: fails(0, 3) })).toEqual([]);
  });

  it('says that it answers again, and how long it did not', () => {
    const { at } = site();
    at(0);
    for (let t = 30; t < 12 * MIN; t += 30) at(t, { pending: fails(0, t / 15) });
    expect(at(12 * MIN)).toEqual([
      expect.objectContaining({
        ts: T0 + 12 * MIN * 1000,
        kind: 'service',
        tone: 'ok',
        title: 'Prometheus answers again',
        body: 'After 12 minutes without an answer.',
        service: { ids: ['prometheus'], state: 'back' },
        href: '/',
      }),
    ]);
    expect(at(13 * MIN)).toEqual([]);
  });

  it('says nothing of one missed answer, nor of its return', () => {
    const { at } = site();
    at(0);
    expect(at(15, { pending: fails(0, 1) })).toEqual([]);
    expect(at(30)).toEqual([]);
  });

  it('says a second outage as it said the first', () => {
    const { words } = site();
    words(0);
    words(30, { pending: fails(0) });
    words(60);
    expect(words(90, { pending: fails(60) })).toEqual([PROMETHEUS_DOWN]);
    expect(words(100)).toEqual([
      ['Prometheus answers again', 'After 40 seconds without an answer.'],
    ]);
  });

  it('says nothing of a service that is down from the start, until it has answered once', () => {
    const { words } = site();
    const down = { pending: never(fails(0)) };
    expect(words(0, { pending: { asOf: null, failure: null } })).toEqual([]);
    expect(words(30, down)).toEqual([]);
    expect(words(60, down)).toEqual([]);
    expect(words(90)).toEqual([]);
    expect(words(120, { pending: fails(90) })).toEqual([PROMETHEUS_DOWN]);
  });

  it('says nothing of a list that never answered, of a pack that does', () => {
    const { words } = site();
    words(0, { supervisionHosts: { asOf: null, failure: null } });
    expect(words(60, { supervisionHosts: never(fails(0)) })).toEqual([]);
    expect(words(90)).toEqual([]);
  });

  it('gives the services of one snapshot one line, with their names and what each costs', () => {
    const { at } = site();
    at(0);
    const down = { operationSummary: fails(0), slurmSummary: fails(5), pending: fails(10) };
    const [line, ...others] = at(60, down);
    expect(others).toEqual([]);
    expect(line).toMatchObject({
      title: 'Operation, Slurm and Prometheus do not answer',
      body: 'The power states and the BMCs may have changed since. The node states and the jobs may have changed since. No charts, no CPU and GPU numbers, and no new alert can fire.',
      service: { ids: ['operation', 'slurm', 'prometheus'], state: 'silent' },
    });
    // One comes back alone, then the two others: the time is of the one that was silent first.
    expect(at(90, { ...down, slurmSummary: { asOf: T0 + 90_000, failure: null } })).toEqual([
      expect.objectContaining({
        title: 'Slurm answers again',
        body: 'After 1 minute without an answer.',
      }),
    ]);
    expect(at(120)).toEqual([
      expect.objectContaining({
        title: 'Operation and Prometheus answer again',
        body: 'After 2 minutes without an answer.',
      }),
    ]);
  });

  it('waits for every read of a service that failed', () => {
    const { words } = site();
    words(0);
    const list = { slurmHosts: fails(0) };
    expect(words(60, { ...list, slurmSummary: fails(0) })).toHaveLength(1);
    expect(words(90, list)).toEqual([]);
    expect(words(120)).toEqual([['Slurm answers again', 'After 2 minutes without an answer.']]);
  });

  it('says of an answer BBUI cannot read that it is one', () => {
    const { words } = site();
    words(0);
    expect(words(30, { pending: fails(0, 2, { kind: 'unreadable' }) })).toEqual([
      ['Prometheus gives no answer BBUI can read', PROMETHEUS_DOWN[1]],
    ]);
    expect(words(60, { pending: fails(0, 3) })).toEqual([]);
    expect(words(90)[0]![0]).toBe('Prometheus answers again');
  });

  it.each<[string, Reads]>([
    ['the list of hosts', { inventory: fails(0) }],
    ['slurmrestd', { jobs: fails(0) }],
    ["BBUI's store", { board: fails(0) }],
    ['a service that refuses', { pending: fails(0, 2, { kind: 'refused' }) }],
    ['a pack that refuses the login', { slurmSummary: fails(0, 2, { refusedLogin: true }) }],
  ])('says nothing of %s: the banner does', (_, reads) => {
    const { at } = site();
    at(0);
    expect(at(30, reads)).toEqual([]);
    expect(at(60)).toEqual([]);
  });

  it('says nothing of a pack that gives old data, nor of a Slurm pack that cannot read Slurm', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    const slurm = { ...TILE, text: 'Slurm not read: no controller' };
    const sources = { ...SOURCES, slurm, operation: { ...TILE, asOf: T0 - 3_600_000 } };
    expect(feed.observe({ ...snap(60, []), sources }).notifications).toEqual([]);
  });

  it('does not take a refusal for the end of a silence', () => {
    const { words } = site();
    words(0);
    words(30, { pending: fails(0) });
    expect(words(60, { pending: fails(60, 1, { kind: 'refused' }) })).toEqual([]);
    // Silent again: the first failure of its row.
    expect(words(75, { pending: fails(75, 1) })).toEqual([]);
    expect(words(90)).toEqual([['Prometheus answers again', 'After 1 minute without an answer.']]);
  });

  describe('a time when nobody asked', () => {
    it('is not counted in how long a service did not answer', () => {
      const { words } = site();
      words(0);
      for (let t = 30; t <= 10 * MIN; t += 30) words(t, { pending: fails(0, t / 15) });
      // The tab is hidden, or the machine sleeps: the failure stays as it was.
      const last = { pending: fails(0, 40) };
      words(20 * MIN, last);
      words(600 * MIN, last);
      expect(words(600 * MIN + 1)).toEqual([
        ['Prometheus answers again', 'After at least 10 minutes without an answer.'],
      ]);
    });

    it('has the time counted from where the read dates its failure after it', () => {
      const { words } = site();
      words(0);
      words(30, { pending: fails(0) });
      // The banner counts from there too.
      const anew = { since: T0 + 600 * MIN * 1000 };
      expect(words(600 * MIN, { pending: fails(0, 3, anew) })).toEqual([]);
      expect(words(602 * MIN, { pending: fails(0, 4, anew) })).toEqual([]);
      expect(words(604 * MIN)).toEqual([
        ['Prometheus answers again', 'After 4 minutes without an answer.'],
      ]);
    });
  });

  describe('a time when nobody asked, for a service whose reads come back one after the other', () => {
    const NIGHT = 600 * MIN;
    /** Slurm silent for ten minutes, then nobody asks until `NIGHT`. */
    function slurmDown() {
      const one = site();
      one.words(0);
      for (let t = 30; t <= 10 * MIN; t += 30) {
        one.words(t, { slurmSummary: fails(0, t / 15), slurmHosts: fails(0, t / 15) });
      }
      return one.words;
    }
    const old = { slurmSummary: fails(0, 40), slurmHosts: fails(0, 40) };

    it('does not count it when they still fail', () => {
      const words = slurmDown();
      const anew = (count: number) => fails(0, count, { since: T0 + NIGHT * 1000 });
      // The first to fail again is dated anew, the other not yet.
      words(NIGHT, { ...old, slurmSummary: anew(41) });
      words(NIGHT + 1, { slurmSummary: anew(41), slurmHosts: anew(41) });
      words(NIGHT + 120, { slurmSummary: anew(42), slurmHosts: anew(42) });
      expect(words(NIGHT + 4 * MIN)).toEqual([
        ['Slurm answers again', 'After 4 minutes without an answer.'],
      ]);
    });

    it('does not count it when they answer', () => {
      const words = slurmDown();
      expect(words(NIGHT, { slurmHosts: old.slurmHosts })).toEqual([]);
      expect(words(NIGHT + 2)).toEqual([
        ['Slurm answers again', 'After at least 10 minutes without an answer.'],
      ]);
    });
  });

  it.each<[string, ReadState]>([
    ['refuses', fails(0, 2, { kind: 'refused' })],
    ['has never answered', never(fails(0))],
  ])('says each outage of a pack that has a list that %s', (_, list) => {
    const { words } = site();
    const well = { slurmHosts: list };
    words(0, { slurmHosts: list.asOf === null ? { asOf: null, failure: null } : list });
    const titles = (...of: Parameters<typeof words>) => words(...of).map(([title]) => title);
    expect(titles(30, well)).toEqual([]);
    expect(titles(60, { ...well, slurmSummary: fails(30) })).toEqual(['Slurm does not answer']);
    expect(titles(90, well)).toEqual(['Slurm answers again']);
    expect(titles(120, { ...well, slurmSummary: fails(90) })).toEqual(['Slurm does not answer']);
  });

  it('says that a pack answers again when one of its lists comes back with a refusal', () => {
    const { words } = site();
    words(0);
    words(30, { slurmSummary: fails(0), slurmHosts: fails(0) });
    const refused = { slurmHosts: fails(0, 1, { kind: 'refused' }) };
    expect(words(60, refused)[0]![0]).toBe('Slurm answers again');
  });

  describe('a silence that may be of BBUI, not of the service', () => {
    const unsure = (count: number) => ({ pending: fails(0, count, { toolSince: null }) });

    it('has no line, nor has its end', () => {
      const { words } = site();
      words(0);
      expect(words(30, { ...unsure(2), alerts: fails(0) })).toEqual([
        ['Alertmanager does not answer', 'The alerts and the silences may have changed since.'],
      ]);
      expect(words(60, unsure(3)).map(([title]) => title)).toEqual(['Alertmanager answers again']);
      expect(words(90)).toEqual([]);
    });

    it('gives no word to the line of the reads that are silent for sure', () => {
      const { words } = site();
      words(0);
      const silences = fails(0, 2, { kind: 'unreadable', toolSince: null });
      expect(words(30, { alerts: fails(0), silences })[0]![0]).toBe('Alertmanager does not answer');
    });

    it('has one once the service itself is silent, which counts from there', () => {
      const { words } = site();
      words(0);
      words(10 * MIN, unsure(40));
      const own = { toolSince: T0 + 10 * MIN * 1000 };
      expect(words(11 * MIN, { pending: fails(0, 42, own) })).toEqual([PROMETHEUS_DOWN]);
      expect(words(12 * MIN)).toEqual([
        ['Prometheus answers again', 'After 2 minutes without an answer.'],
      ]);
    });

    it('does not end an outage told before, nor counts in its length', () => {
      const { words } = site();
      words(0);
      for (let t = 30; t <= 5 * MIN; t += 30) words(t, { pending: fails(0, t / 15) });
      expect(words(6 * MIN, unsure(21))).toEqual([]);
      expect(words(20 * MIN, unsure(80))).toEqual([]);
      expect(words(21 * MIN)).toEqual([
        ['Prometheus answers again', 'After at least 5 minutes without an answer.'],
      ]);
    });
  });

  it('forgets a silence whose reads were dropped with the role: no answer ends it', () => {
    const { words } = site();
    const none = { asOf: null, failure: null };
    words(0);
    expect(words(30, { audit: fails(0) }).map(([title]) => title)).toEqual([
      'Loki does not answer',
    ]);
    expect(words(60, { audit: none })).toEqual([]);
    expect(words(90)).toEqual([]);
  });

  it('judges the services by the reads it is given apart, and the alerts by those of the snapshot', () => {
    const feed = createFeed(CAPS);
    const s = snap(0, []);
    feed.observe(s);
    const site = { sources: SOURCES, reads: { ...s.reads, pending: fails(0) }, bbui: null };
    feed.note(snap(1, downs(1)), site);
    const { notifications, reads } = feed.observe(snap(5, downs(1)), site);
    expect(notifications.map((n) => n.title)).toEqual([
      'NodeDown firing',
      'Prometheus does not answer',
    ]);
    expect(reads.pending.failure).toBeNull();
  });

  it('keeps its last 40 lines, those of the services among them', () => {
    const feed = createFeed(CAPS);
    feed.observe(snap(0, []));
    for (let i = 1; i <= 25; i++) {
      const s = snap(100 * i, []);
      feed.note({ ...s, reads: { ...s.reads, pending: fails(100 * i - 30) } });
      feed.note(snap(100 * i + 10, []));
    }
    const { notifications } = feed.observe(snap(2600, []));
    expect(notifications).toHaveLength(40);
    expect(new Set(notifications.map((n) => n.id)).size).toBe(40);
  });

  describe('for a viewer, who never reads Loki', () => {
    const viewed = (...of: Parameters<ReturnType<typeof site>['at']>[]) => {
      const { at } = site();
      return of.flatMap((one) => at(...one)).map(forViewer);
    };

    it('leaves out its line, and its name in a line with others', () => {
      expect(viewed([0], [30, { audit: fails(0) }], [60])).toEqual([null, null]);
      const both = { audit: fails(0), pending: fails(0) };
      expect(viewed([0], [30, both], [60])).toMatchObject([
        { title: PROMETHEUS_DOWN[0], body: PROMETHEUS_DOWN[1], service: { ids: ['prometheus'] } },
        { title: 'Prometheus answers again', body: 'After 1 minute without an answer.' },
      ]);
    });

    it('gives the other lines as they are, and no job', () => {
      const { at } = site();
      at(0);
      const [line] = at(30, { pending: fails(0) });
      expect(forViewer(line!)).toBe(line);
      const alertLine = { ...line!, kind: 'alert' as const, service: null };
      expect(forViewer(alertLine)).toBe(alertLine);
      expect(forViewer({ ...alertLine, kind: 'job' })).toBeNull();
    });
  });
});
