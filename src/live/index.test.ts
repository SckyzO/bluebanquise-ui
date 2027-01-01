import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSlurmJobs } from '../../server/relay/slurmrestd';
import type { OptionalTool } from '../app/mode';
import type { Role } from '../app/role';
import { LoginRefused } from '../app/session';
import { LIVE_DEFAULTS } from '../config';
import { DEFAULT_ALERT_RULES } from '../data/hostOf';
import { hostEvents } from '../data/hostEvents';
import { noDataText } from '../data/noData';
import { outagesOf } from '../data/outages';
import { leftOutText } from '../data/packs';
import { GPU_INVENTORY } from '../data/promql';
import type { HostRead, PackId, Snapshot } from '../data/model';
import { readRefreshError } from '../data/refreshError';
import { servicesOf } from '../data/services';
import { troublesOf } from '../data/troubles';
import type { AmAlertV2 } from '../data/wire';
import { createArrivals } from './arrivals';
import { browserClock, type Clock } from './clock';
import alerts from './fixtures/alerts.json';
import error422 from './fixtures/error-422.json';
import gpuInventory from './fixtures/gpu-inventory.json';
import hosts from './fixtures/hosts.json';
import promAlerts from './fixtures/prom-alerts.json';
import {
  absent,
  ALERTS,
  amAlert,
  AUDIT_LINES,
  auditAnswer,
  BATCH_JOBS,
  cut,
  down,
  firing,
  hang,
  hostDetail,
  HOSTS,
  json,
  liveSite,
  LOG_LINES,
  LOG_UNITS,
  opened,
  OPERATION_JOBS,
  PENDING,
  pending,
  PROBE_GROUPS,
  QUERY,
  RANGE,
  refuse,
  routesOf,
  RULES,
  SILENCES,
  SLURM_HOSTS,
  SLURM_JOBS,
  stopped,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  together,
  type Answer,
} from './fixtures/site';
import { BOARD, recordOf } from './fixtures/store';
import { HUNG_WAIT_MS, LOGIN_FRESH_MS, READ_TIMEOUT_MS } from './http';

const START = Date.parse('2026-12-23T10:00:00Z');
const SECOND = 1_000;
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const READS = [HOSTS, ALERTS, SILENCES, PENDING, QUERY];
/** For a test that plays hours of a tab hidden again and again. */
const HIDDEN_TIMEOUT = 20_000;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(async () => {
  // What a test leaves in flight ends before the real clock is back: an answer that came after would
  // set a real timer, and its site would read everything again in the middle of a later test.
  await pass(0);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const times = (asked: string[], url: string) => asked.filter((one) => one === url).length;
const counts = (asked: string[]) => READS.map((url) => times(asked, url));
/** `ms` later without a timer that ran: what a laptop that slept finds. */
const sleep = (ms: number) => vi.setSystemTime(Date.now() + ms);
const FIVE = ['c017', 'c018', 'c212', 'c330', 'g042'].map((host) => amAlert('NodeDown', { host }));

describe('createLiveSource', () => {
  it('knows nothing before its reads answer, says so of each source, and asks nothing alone', async () => {
    const { source, asked } = liveSite();
    const snapshot = source.getSnapshot();
    expect(snapshot).toMatchObject({ now: START, hosts: [], inventory: [], alerts: [] });
    expect(snapshot.unreached).toEqual([]);
    const tiles = Object.values(snapshot.sources);
    expect(tiles).toHaveLength(6);
    for (const tile of tiles) expect(tile).toMatchObject({ asOf: 0 });
    const reads = Object.values(snapshot.reads);
    expect(reads).toHaveLength(14);
    for (const read of reads) expect(read).toEqual({ asOf: null, failure: null });
    await pass(HOUR);
    expect(asked).toEqual([]);
    expect(source.getSnapshot()).toBe(snapshot);
  });

  it('reads each source at its own period', async () => {
    const { asked, urls } = opened();
    await pass(11 * MINUTE);
    expect(counts(asked)).toEqual([2, 67, 67, 45, 2]);
    expect([...new Set(urls())].sort()).toEqual(
      [
        HOSTS,
        ALERTS,
        SILENCES,
        PENDING,
        `${QUERY}?${new URLSearchParams({ query: GPU_INVENTORY })}`,
        ...Object.values(SUMMARIES),
        `${BOARD}?${new URLSearchParams({ today: '2026-12-23T00:00:00.000Z' })}`,
      ].sort()
    );
  });

  it('gives what they answer, in the model of the pages', async () => {
    const { snapshot } = opened();
    await pass(SECOND);
    const { hosts, inventory, alerts, silences, sources, reads } = snapshot();
    expect(hosts.map((h) => h.name)).toEqual(['c017', 'c018', 'c212', 'c330', 'g042', 'mg1']);
    expect(hosts[0]).toMatchObject({
      group: 'fn_compute',
      rack: 'r01',
      packs: { supervision: 'error', operation: 'ok', slurm: 'maintenance' },
      fed: 'maintenance',
    });
    expect(alerts.map((a) => [a.name, a.host, a.state])).toEqual([
      ['DemoHostDown', 'c212', 'firing'],
      ['PrometheusAlertmanagerE2eDeadManSwitch', null, 'firing'],
      ['SlurmNodeCritical', 'c018', 'firing'],
      ['HostSystemLoadHigh', 'c017', 'silenced'],
      ['IpmiExporterDown', 'c330', 'pending'],
      ['IpmiExporterDown', 'c330', 'pending'],
    ]);
    expect(silences).toHaveLength(1);
    expect(sources.alertmanager).toMatchObject({ failure: null, refresh: 10 });
    expect(sources.prometheus).toMatchObject({ failure: null, refresh: 15 });
    expect(sources.loki.asOf).toBe(0);
    expect(reads.inventory.asOf).toBe(START);
    expect(reads.jobs.asOf).toBeNull();
    expect(inventory.find((h) => h.name === 'g042')?.gpus).toEqual(
      Array(4).fill('NVIDIA H100 80GB HBM3')
    );
    expect(inventory.find((h) => h.name === 'c017')?.gpus).toEqual([]);
  });

  it('says nothing of the GPUs until their read answers', async () => {
    const { snapshot, answers } = opened({ [QUERY]: down });
    await pass(SECOND);
    expect(snapshot().inventory).toHaveLength(6);
    for (const host of snapshot().inventory) expect(host).not.toHaveProperty('gpus');
    answers[QUERY] = () => json(gpuInventory);
    await pass(31 * SECOND);
    expect(snapshot().inventory.find((h) => h.name === 'g042')?.gpus).toHaveLength(4);
  });

  it("reads the hosts of the alerts by the site's own settings", async () => {
    const { snapshot } = opened(
      {},
      liveSite({
        ...LIVE_DEFAULTS,
        hosts: { ...LIVE_DEFAULTS.hosts, labels: ['host'] },
        alerts: {
          ...LIVE_DEFAULTS.alerts,
          ignore: [{ name: 'severity', op: '=', value: 'warning' }],
          clusterWide: ['DemoHostDown'],
        },
      })
    );
    await pass(SECOND);
    expect(snapshot().alerts.map((a) => [a.name, a.host])).toEqual([
      ['DemoHostDown', null],
      ['PrometheusAlertmanagerE2eDeadManSwitch', null],
      ['SlurmNodeCritical', 'mg1'],
      ['IpmiExporterDown', 'c330'],
      ['IpmiExporterDown', 'c330'],
    ]);
  });

  it("reads the racks and the islands by the site's own prefixes", async () => {
    const racksOf = async (hosts: Partial<typeof LIVE_DEFAULTS.hosts>) => {
      const groups = ['bay7', 'cell_2', 'rack_r01'];
      const { snapshot, leave } = opened(
        { [HOSTS]: () => json({ hosts: [{ host: 'c017', group: 'fn_compute', groups }] }) },
        liveSite({ ...LIVE_DEFAULTS, hosts: { ...LIVE_DEFAULTS.hosts, ...hosts } })
      );
      await pass(SECOND);
      leave();
      const { rack, rackGroup } = snapshot().hosts[0]!;
      return [rack, rackGroup, snapshot().inventory[0]!.island];
    };
    expect(await racksOf({})).toEqual(['r01', 'rack_r01', null]);
    const own = { rackPrefix: ['bay'], islandPrefix: ['cell'] };
    expect(await racksOf(own)).toEqual(['7', 'bay7', 'Cell 2']);
  });

  it("dates everything by the site's time when the browser is an hour late", async () => {
    const late = (body: unknown) => () =>
      new Response(JSON.stringify(body), {
        headers: { Date: new Date(Date.now() + HOUR).toUTCString() },
      });
    const { snapshot, asked } = opened({
      [ALERTS]: late(alerts),
      [SILENCES]: late([]),
      [PENDING]: late(promAlerts),
      [QUERY]: late(gpuInventory),
    });
    await pass(SECOND);
    expect(snapshot().now).toBe(START + HOUR + SECOND);
    expect(snapshot().reads.alerts.asOf).toBe(START + HOUR);
    // The waits are the browser's: nothing is read again for it.
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe('the snapshots', () => {
  it('come out with an answer, once for those of the second after, and every 5 s without any', async () => {
    const releases: (() => void)[] = [];
    const held =
      (body: unknown): Answer =>
      () =>
        new Promise((resolve) => releases.push(() => resolve(json(body))));
    const { snapshots, snapshot, answers } = opened({
      [HOSTS]: held(hosts),
      [ALERTS]: held(alerts),
      [SILENCES]: hang,
      [PENDING]: held(promAlerts),
      [QUERY]: hang,
      [BOARD]: hang,
      ...Object.fromEntries(Object.values(SUMMARIES).map((url) => [url, hang])),
    });
    await pass(1_200);
    expect(snapshots).toHaveLength(0);
    for (const release of releases) {
      release();
      await pass(200);
    }
    expect(releases).toHaveLength(3);
    await pass(200);
    expect(snapshots).toHaveLength(1);
    expect(snapshot().now).toBe(START + 1_200);
    // Alertmanager's, asked first. The host list waits for the login to be checked.
    expect(snapshot().alerts).toHaveLength(4);
    expect(snapshot().hosts).toEqual([]);
    await pass(SECOND);
    expect(snapshots).toHaveLength(2);
    expect(snapshot().alerts).toHaveLength(6);
    expect(snapshot().hosts).toHaveLength(6);
    for (const url of READS) answers[url] = hang;
    await pass(5 * SECOND);
    expect(snapshots).toHaveLength(3);
    expect(snapshot()).toBe(snapshots[2]);
    expect(snapshots[2]!.now).toBe(snapshots[1]!.now + 5 * SECOND);
  });

  it('are never two in one second, whenever the answers come', async () => {
    const after =
      (ms: number, body: unknown): Answer =>
      () =>
        new Promise((resolve) => setTimeout(() => resolve(json(body)), ms));
    const { snapshots } = opened({
      [HOSTS]: after(1_700, hosts),
      [ALERTS]: after(340, alerts),
      [SILENCES]: after(130, []),
      [PENDING]: after(920, promAlerts),
    });
    await pass(2 * MINUTE);
    const gaps = snapshots.slice(1).map((s, i) => s.now - snapshots[i]!.now);
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(SECOND);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(5 * SECOND);
  });

  it('keep the objects that did not change', async () => {
    const { snapshots, answers } = opened();
    await pass(SECOND);
    answers[ALERTS] = () => json([amAlert('NodeDown', { host: 'mg1' }), ...alerts]);
    await pass(11 * SECOND);
    const [first] = snapshots;
    const last = snapshots.at(-1)!;
    expect(last).not.toBe(first);
    for (const key of ['hosts', 'inventory', 'silences', 'board', 'unreached'] as const) {
      expect(last[key], key).toBe(first![key]);
    }
    expect(last.alerts).not.toBe(first!.alerts);
    expect(last.alerts).toHaveLength(7);
    for (const alert of first!.alerts) expect(last.alerts).toContain(alert);
  });
});

describe('reads that begin together', () => {
  const TOOLS = new Set<OptionalTool>(['loki', 'slurmrestd']);
  const later =
    (ms: number, answer: Answer): Answer =>
    async (query, signal, given) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return answer(query, signal, given);
    };
  /** A site whose packs, tools and store take from 30 to 140 ms to answer. */
  function slowSite(role: Role, first: Record<string, Answer> = {}) {
    const site = liveSite(LIVE_DEFAULTS, browserClock, undefined, TOOLS);
    site.become({ user: 'jdoe', role });
    const slowed = [ALERTS, HOSTS, PENDING, QUERY, SLURM_HOSTS, AUDIT_LINES, BATCH_JOBS];
    slowed.forEach((url, i) => (site.answers[url] = later(30 + 10 * i, site.answers[url]!)));
    site.answers[BOARD] = later(140, (_query, _signal, given) => given!());
    Object.assign(site.answers, first);
    return site;
  }
  /** The reads of this snapshot that have neither answered nor failed. */
  const silentIn = ({ reads }: Snapshot) =>
    Object.entries(reads).flatMap(([name, { asOf, failure }]) =>
      asOf === null && failure === null ? [name] : []
    );

  it.each(['viewer', 'operator'] as const)(
    'show a page that opens as soon as they have all answered: %s',
    async (role) => {
      const { snapshots } = opened({}, slowSite(role));
      await pass(500);
      expect(snapshots).toHaveLength(1);
      const [first] = snapshots;
      expect(first!.hosts).toHaveLength(6);
      expect(first!.alerts).toHaveLength(6);
      const ofOperator = ['supervisionHosts', 'slurmHosts', 'operationJobs', 'slurmJobs', 'jobs'];
      for (const name of ofOperator) {
        expect(silentIn(first!).includes(name), name).toBe(role === 'viewer');
      }
    }
  );

  it('do not wait for more than a failure of those that fail', async () => {
    const { snapshots } = opened(
      {},
      slowSite('operator', {
        [SUMMARIES.slurm]: absent,
        [SUMMARIES.operation]: down,
        [PENDING]: () => json({ error: 'Forbidden' }, 403),
        [BATCH_JOBS]: down,
      })
    );
    await pass(500);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]!.hosts).toHaveLength(6);
    expect(snapshots[0]!.reads.slurmSummary.failure).toMatchObject({ kind: 'absent' });
  });

  it('show the rest after a second, no later, when a pack says nothing', async () => {
    const { snapshots } = opened({}, slowSite('operator', { [SUMMARIES.slurm]: hang }));
    await pass(SECOND - 1);
    expect(snapshots).toHaveLength(0);
    await pass(1);
    expect(snapshots).toHaveLength(1);
    expect(snapshots[0]!.hosts).toHaveLength(6);
    expect(snapshots[0]!.reads.supervisionSummary.asOf).not.toBeNull();
    expect(snapshots[0]!.reads.slurmSummary).toEqual({ asOf: null, failure: null });
    expect(snapshots[0]!.notifications).toEqual([]);
  });

  it.each([
    ['its routes', 200, 0],
    ['the record of the store', 0, 400],
  ])('have the page of a host wait for %s', async (_, routeMs, recordMs) => {
    const site = slowSite('operator', {
      // The other routes of the host are asked after this one.
      [routesOf('c017').detail]: later(routeMs, () => json(hostDetail('c017'))),
      [recordOf('c017')]: later(recordMs, (_query, _signal, given) => given!()),
    });
    const { source } = opened({}, site);
    const read: (HostRead | null)[] = [];
    source.subscribe(() => read.push(source.hostDetail('c017')));
    source.watchHosts(['c017'], 'page');
    await pass(900);
    const seen = expect.objectContaining({ failure: null, asOf: expect.any(Number) as number });
    expect(read).toEqual([
      expect.objectContaining({
        status: 'ready',
        reads: { supervision: seen, events: seen, config: seen, inventory: seen, store: seen },
      }),
    ]);
  });

  it('have the page of a host wait for a note written while its tab was hidden', async () => {
    const site = slowSite('operator', {
      [recordOf('c017')]: later(60, (_query, _signal, given) => given!()),
    });
    const { source, hide, store } = opened({}, site);
    source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    hide(true);
    await pass(MINUTE);
    store.as({ user: 'pdurand', role: 'operator' }).addNote(['c017'], 'The fan is noisy');
    const notes: number[] = [];
    source.subscribe(() => {
      const read = source.hostDetail('c017');
      if (read?.status === 'ready') notes.push(read.store.notes.length);
    });
    hide(false);
    await pass(500);
    expect(notes.at(-1)).toBe(1);
  });

  it('show what comes just after them at the next tick, as if they had not come out', async () => {
    const { source, snapshots } = opened({}, slowSite('operator'));
    await pass(500);
    expect(snapshots).toHaveLength(1);
    source.watchHosts(['c017'], 'page');
    await pass(499);
    expect(snapshots).toHaveLength(1);
    await pass(1);
    expect(snapshots).toHaveLength(2);
  });

  it('leave the pace of the next snapshots as it was', async () => {
    const { source, snapshots } = opened(
      {},
      slowSite('operator', {
        [routesOf('c017').detail]: later(50, () => json(hostDetail('c017'))),
        [recordOf('c017')]: later(150, (_query, _signal, given) => given!()),
      })
    );
    await pass(500);
    expect(snapshots).toHaveLength(1);
    await pass(700);
    // What the page last drew: nothing tells it that a route has answered but a snapshot.
    let unread = ['nothing drawn yet'];
    source.subscribe(() => {
      const read = source.hostDetail('c017');
      if (read?.status !== 'ready') return;
      unread = Object.entries(read.reads).flatMap(([name, { asOf }]) => (asOf ? [] : [name]));
    });
    source.watchHosts(['c017'], 'page');
    await pass(100);
    expect(unread).not.toEqual([]);
    await pass(700);
    expect(unread).toEqual([]);
  });

  it('make no more snapshots than one each time, beside those of every second', async () => {
    const { source, hide, snapshots } = opened(
      {},
      slowSite('operator', {
        [recordOf('c017')]: later(150, (_query, _signal, given) => given!()),
      })
    );
    await pass(300);
    expect(snapshots).toHaveLength(1);
    // What is asked once they are in waits for the tick, answer after answer.
    source.watchHosts(['c017'], 'page');
    await pass(600);
    expect(snapshots).toHaveLength(1);
    await pass(100);
    expect(snapshots).toHaveLength(2);
    await pass(9 * SECOND);
    hide(true);
    await pass(5 * MINUTE);
    const before = snapshots.length;
    hide(false);
    // As the tab shows, when all are in, then at the tick.
    await pass(1.5 * SECOND);
    expect(snapshots.length - before).toBeLessThanOrEqual(3);
  });

  it('do not show an operator an emptier page while they are read, once a viewer becomes one', async () => {
    const { become, snapshots } = opened({}, slowSite('viewer'));
    await pass(200);
    expect(snapshots).toHaveLength(1);
    become({ user: 'jdoe', role: 'operator' });
    expect(snapshots).toHaveLength(1);
    await pass(300);
    expect(snapshots).toHaveLength(2);
    expect(silentIn(snapshots[1]!)).not.toContain('board');
    expect(silentIn(snapshots[1]!)).not.toContain('slurmHosts');
  });

  it('go on when the role changes before they are all in', async () => {
    const site = slowSite('viewer', { [HOSTS]: later(300, () => json(hosts)) });
    const { become, snapshot } = opened({}, site);
    await pass(50);
    become({ user: 'jdoe', role: 'operator' });
    await pass(240);
    expect(snapshot().hosts).toEqual([]);
    await pass(200);
    expect(snapshot().hosts).toHaveLength(6);
    expect(silentIn(snapshot())).not.toContain('slurmHosts');
  });

  it('show what is new as soon as they have all answered, after a sleep', async () => {
    const { snapshot } = opened({}, slowSite('operator'));
    await pass(10 * SECOND);
    sleep(2 * HOUR);
    // The first tick finds the sleep.
    await pass(SECOND);
    const wokeAt = START + 11 * SECOND + 2 * HOUR;
    await pass(500);
    for (const [name, { asOf }] of Object.entries(snapshot().reads)) {
      expect(asOf, name).toBeGreaterThanOrEqual(wokeAt - SECOND);
    }
  });

  it('show what is new as soon as they have all answered, once a login is no longer held back', async () => {
    const { session, unblock, snapshot } = opened({}, slowSite('operator'));
    await pass(10.5 * SECOND);
    session.block('Too many failed logins', 60);
    await pass(10 * SECOND);
    const freeAt = Date.now();
    unblock();
    await pass(400);
    for (const [name, { asOf }] of Object.entries(snapshot().reads)) {
      expect(asOf, name).toBeGreaterThanOrEqual(freeAt);
    }
  });

  it('do not wait for the alert rules, which are not in the snapshot', async () => {
    const { source, snapshots } = opened({}, slowSite('operator', { [RULES]: hang }));
    source.rules.subscribe(() => {});
    await pass(500);
    expect(snapshots).toHaveLength(1);
  });

  it('do not wait for a host that the site does not have', async () => {
    const { source, snapshots } = opened({}, slowSite('operator'));
    source.watchHosts(['zz9'], 'page');
    await pass(500);
    expect(snapshots).toHaveLength(1);
    expect(source.hostDetail('zz9')).toBeNull();
  });

  it('show what is new as soon as they have all answered, in a tab that shows again', async () => {
    const { hide, answers, snapshot } = opened({}, slowSite('operator'));
    await pass(10 * SECOND);
    hide(true);
    await pass(5 * MINUTE);
    answers[SUMMARIES.supervision] = () =>
      json(summaryNow('supervision', { mg1: { state: 'error', text: 'node: down' } }));
    const shownAt = Date.now();
    hide(false);
    await pass(500);
    expect(snapshot().hosts.find((h) => h.name === 'mg1')?.packs.supervision).toBe('error');
    expect(snapshot().reads.supervisionSummary.asOf).toBeGreaterThanOrEqual(shownAt);
  });

  it('show a tab opened hidden as soon as they have all answered', async () => {
    const site = slowSite('operator');
    site.hide(true);
    const { hide, snapshot } = opened({}, site);
    await pass(MINUTE + 300);
    expect(snapshot().hosts).toEqual([]);
    hide(false);
    await pass(500);
    expect(snapshot().hosts).toHaveLength(6);
    expect(silentIn(snapshot())).not.toContain('slurmHosts');
  });

  it("show no more at once of what a login that becomes a viewer's may not read", async () => {
    const { become, snapshots, snapshot } = opened({}, slowSite('operator'));
    await pass(200);
    expect(snapshots).toHaveLength(1);
    expect(snapshot().jobs.running).not.toEqual([]);
    become({ user: 'jdoe', role: 'viewer' });
    expect(snapshot().jobs.running).toEqual([]);
  });

  it("show an operator's page as soon as they have all answered, once a viewer becomes one", async () => {
    const { become, snapshot } = opened({}, slowSite('viewer'));
    await pass(10 * SECOND);
    become({ user: 'jdoe', role: 'operator' });
    await pass(500);
    expect(silentIn(snapshot())).not.toContain('slurmHosts');
    expect(silentIn(snapshot())).not.toContain('board');
    expect(snapshot().silences).toHaveLength(1);
  });
});

describe('the notifications', () => {
  it('leave out what fires at the first answer, even when its host changes after', async () => {
    let release = () => {};
    const lost = amAlert('PrometheusDown', { instance: 'prometheus:9090' });
    const { snapshot, snapshots, answers } = opened({
      [HOSTS]: () => new Promise((resolve) => (release = () => resolve(json(hosts)))),
      [ALERTS]: () => json([...FIVE.slice(0, 4), lost]),
    });
    await pass(8 * SECOND);
    expect(snapshot().alerts.find((a) => a.name === 'PrometheusDown')?.host).toBe('prometheus');
    expect(snapshot().notifications).toEqual([]);
    release();
    await pass(20 * SECOND);
    expect(snapshot().alerts.find((a) => a.name === 'PrometheusDown')?.host).toBeNull();
    for (const s of snapshots) expect(s).toMatchObject({ notifications: [], events: [] });

    answers[ALERTS] = () => json([...FIVE, lost]);
    await pass(20 * SECOND);
    expect(snapshot().notifications).toHaveLength(1);
    expect(snapshot().notifications[0]?.title).toBe('NodeDown firing');
  });

  it('come when the group wait ends, though an answer has just made a snapshot', async () => {
    let release = () => {};
    const { answers, snapshot } = opened({
      [SILENCES]: hang,
      [BOARD]: hang,
      [PENDING]: () => new Promise((resolve) => (release = () => resolve(json(promAlerts)))),
    });
    await pass(9 * SECOND);
    answers[ALERTS] = () =>
      new Promise((resolve) => setTimeout(() => resolve(json([...alerts, ...FIVE])), 300));
    await pass(1_300);
    expect(snapshot().alerts).toHaveLength(alerts.length + FIVE.length);
    // 3.9 s after the alerts: too early for their notification.
    await pass(3_900);
    release();
    await pass(0);
    expect(snapshot().reads.pending.asOf).toBe(Date.now());
    expect(snapshot().notifications).toEqual([]);
    // The second tick after: the first comes less than a second after the last snapshot.
    await pass(1_800);
    expect(snapshot().notifications).toHaveLength(1);
  });
});

describe('the lines of the services in the bell', () => {
  type Site = ReturnType<typeof opened>;
  const told = ({ snapshot }: Pick<Site, 'snapshot'>) =>
    snapshot()
      .notifications.filter((n) => n.kind === 'service')
      .map((n) => [n.title, n.body]);
  const titles = (site: Pick<Site, 'snapshot'>) => told(site).map(([title]) => title);
  const DOWN = [
    'Prometheus does not answer',
    'No charts, no CPU and GPU numbers, and no new alert can fire.',
  ];
  const well = () => json(promAlerts);

  it('come with the banner, at the second read that fails, then when it answers again', async () => {
    const site = opened();
    const { answers, snapshot } = site;
    await pass(SECOND);
    answers[PENDING] = down;
    await pass(15 * SECOND);
    expect(snapshot().reads.pending.failure).toMatchObject({ count: 1 });
    expect(told(site)).toEqual([]);
    await pass(15 * SECOND);
    expect(troublesOf(snapshot(), { canRead: true, hasLoki: false })).not.toBeNull();
    expect(told(site)).toEqual([DOWN]);
    const [line] = snapshot().notifications;
    await pass(11 * MINUTE + 30 * SECOND);
    // The same object: the bell does not draw it again.
    expect(snapshot().notifications).toEqual([line]);
    expect(snapshot().notifications[0]).toBe(line);
    answers[PENDING] = well;
    await pass(30 * SECOND);
    expect(told(site)).toEqual([
      ['Prometheus answers again', 'After 12 minutes without an answer.'],
      DOWN,
    ]);
  });

  it('leave out a service that is down when the page opens, until it has answered', async () => {
    const site = opened({ [PENDING]: down });
    const { answers, snapshot } = site;
    await pass(5 * MINUTE);
    expect(outagesOf(snapshot()).map(({ id }) => id)).toEqual(['prometheus']);
    answers[PENDING] = well;
    await pass(MINUTE);
    expect(outagesOf(snapshot())).toEqual([]);
    expect(told(site)).toEqual([]);
    answers[PENDING] = down;
    await pass(MINUTE);
    expect(told(site)).toEqual([DOWN]);
  });

  describe('when the tab was hidden, or the machine slept', () => {
    const WAYS: [string, (site: Site, ms: number) => Promise<void>][] = [
      [
        'a tab hidden',
        async ({ hide }, ms) => {
          hide(true);
          await pass(ms);
          hide(false);
        },
      ],
      [
        'a machine that slept',
        async (_, ms) => {
          sleep(ms);
          await pass(SECOND);
        },
      ],
    ];

    it.each(WAYS)('say nothing on return: %s', async (_, away) => {
      const site = opened();
      const { snapshots } = site;
      await pass(20 * SECOND);
      await away(site, 2 * HOUR);
      await pass(MINUTE);
      expect(snapshots.flatMap((s) => s.notifications)).toEqual([]);
    });

    it.each(WAYS)(
      'say nothing of a read that failed once before, and once on return, before the network: %s',
      async (name, away) => {
        const site = opened();
        const { answers, snapshot, snapshots } = site;
        const urls = [HOSTS, ALERTS, SILENCES, PENDING, ...Object.values(SUMMARIES)];
        const before = urls.map((url) => answers[url]!);
        await pass(SECOND);
        answers[PENDING] = down;
        await pass(15 * SECOND);
        expect(snapshot().reads.pending.failure).toMatchObject({ count: 1 });
        // Alertmanager is read in a hidden tab too: there, it answers.
        if (name === 'a machine that slept') for (const url of urls) answers[url] = down;
        await away(site, 2 * HOUR);
        await pass(SECOND);
        expect(snapshot().reads.pending.failure).toMatchObject({ count: 1 });
        urls.forEach((url, i) => (answers[url] = before[i]!));
        await pass(MINUTE);
        expect(snapshots.flatMap((s) => s.notifications)).toEqual([]);
      }
    );

    it.each(WAYS)(
      'say how long a service was seen silent, not how long nobody asked: %s',
      async (_, away) => {
        const site = opened();
        const { answers } = site;
        await pass(SECOND);
        answers[PENDING] = down;
        await pass(5 * MINUTE);
        answers[PENDING] = well;
        await away(site, HOUR);
        await pass(MINUTE);
        expect(told(site)).toEqual([
          ['Prometheus answers again', 'After at least 5 minutes without an answer.'],
          DOWN,
        ]);
      }
    );
  });

  it('count from the return of the page when the service is still silent then', async () => {
    const site = opened();
    const { answers } = site;
    await pass(SECOND);
    answers[PENDING] = down;
    await pass(5 * MINUTE);
    sleep(9 * HOUR);
    await pass(4 * MINUTE + 10 * SECOND);
    answers[PENDING] = well;
    await pass(15 * SECOND);
    expect(told(site)).toEqual([
      ['Prometheus answers again', 'After 4 minutes without an answer.'],
      DOWN,
    ]);
  });

  it('count from the return too for a pack that hangs, whose reads fail one after the other', async () => {
    const site = liveSite();
    site.become({ user: 'jdoe', role: 'operator' });
    const { answers, hide, snapshot } = opened({}, site);
    const urls = [SUMMARIES.slurm, SLURM_HOSTS, SLURM_JOBS];
    const before = urls.map((url) => answers[url]!);
    await pass(SECOND);
    for (const url of urls) answers[url] = hang;
    await pass(10 * MINUTE);
    expect(titles({ snapshot })).toEqual(['Slurm does not answer']);
    hide(true);
    await pass(HOUR);
    hide(false);
    await pass(5 * MINUTE);
    urls.forEach((url, i) => (answers[url] = before[i]!));
    await pass(5 * MINUTE);
    const [[title, body]] = told({ snapshot }) as [[string, string]];
    expect(title).toBe('Slurm answers again');
    expect(body).toMatch(/^After \d minutes without an answer\.$/);
  });

  describe('while BBUI checks no login', () => {
    it('say nothing, nor once it does again, before each service has answered', async () => {
      const site = opened();
      const { session, unblock, answers, snapshot, snapshots } = site;
      await pass(SECOND);
      session.block('Too many failed logins', 600);
      await pass(10 * MINUTE);
      expect(outagesOf(snapshot())).not.toEqual([]);
      // Slow to answer, as snapshots go on.
      for (const url of [ALERTS, PENDING]) {
        const answer = answers[url]!;
        answers[url] = (...of) =>
          new Promise((resolve) => setTimeout(() => resolve(answer(...of)), 8 * SECOND));
      }
      const [first] = Object.values(SUMMARIES);
      const summary = answers[first!]!;
      answers[first!] = down;
      unblock();
      await pass(5 * SECOND);
      // One read that fails is one: those of the block do not count.
      answers[first!] = summary;
      await pass(2 * MINUTE);
      expect(outagesOf(snapshot())).toEqual([]);
      expect(snapshots.flatMap((s) => s.notifications)).toEqual([]);
    });

    it('tell of a service that is silent twice after it', async () => {
      const site = opened();
      const { session, unblock, answers } = site;
      await pass(SECOND);
      session.block('Too many failed logins', 600);
      answers[PENDING] = down;
      await pass(10 * MINUTE);
      unblock();
      await pass(5 * SECOND);
      expect(titles(site)).toEqual([]);
      await pass(30 * SECOND);
      expect(titles(site)).toEqual([DOWN[0]]);
    });

    it('tell of a pack whose lists the role no longer reads since', async () => {
      const site = opened();
      const { session, unblock, answers, become } = site;
      become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      session.block('Too many failed logins', 600);
      await pass(10 * MINUTE);
      unblock();
      become({ user: 'jdoe', role: 'viewer' });
      await pass(MINUTE);
      answers[SUMMARIES.operation] = down;
      await pass(2 * MINUTE);
      expect(titles(site)).toEqual(['Operation does not answer']);
    });

    it('tell that a service answers again only once it is over', async () => {
      const site = opened();
      const { session, unblock, answers } = site;
      await pass(SECOND);
      answers[PENDING] = down;
      await pass(MINUTE);
      expect(titles(site)).toEqual([DOWN[0]]);
      session.block('Too many failed logins', 600);
      answers[PENDING] = well;
      await pass(10 * MINUTE);
      expect(titles(site)).toEqual([DOWN[0]]);
      unblock();
      await pass(SECOND);
      expect(titles(site)).toEqual(['Prometheus answers again', DOWN[0]]);
    });
  });

  it('tell of Loki after a time when BBUI checked no login', async () => {
    const site = opened({}, liveSite(LIVE_DEFAULTS, browserClock, undefined, new Set(['loki'])));
    const { session, unblock, answers, become } = site;
    become({ user: 'jdoe', role: 'operator' });
    await pass(SECOND);
    session.block('Too many failed logins', 600);
    await pass(10 * MINUTE);
    unblock();
    await pass(5 * MINUTE);
    answers[AUDIT_LINES] = down;
    await pass(5 * MINUTE);
    expect(titles(site)).toEqual(['Loki does not answer']);
  });

  it('count from the first failure after a time when BBUI checked no login', async () => {
    const site = opened();
    const { session, unblock, answers } = site;
    await pass(SECOND);
    session.block('Too many failed logins', 600);
    await pass(10 * MINUTE);
    answers[PENDING] = down;
    unblock();
    await pass(5 * MINUTE);
    answers[PENDING] = well;
    await pass(15 * SECOND);
    expect(told(site)).toEqual([
      ['Prometheus answers again', 'After 5 minutes without an answer.'],
      DOWN,
    ]);
  });

  describe('while BBUI itself does not answer', () => {
    const RELAYED = [ALERTS, SILENCES, PENDING, BOARD];
    const PACK_READS = [HOSTS, ...Object.values(SUMMARIES)];
    /** What the page gets of the relay and of the packs, until the function it gives is called. */
    function lose({ answers, login }: Site, ofRelay: Answer, ofPacks?: Answer) {
      const before = { ...answers };
      for (const url of RELAYED) answers[url] = ofRelay;
      if (ofPacks) for (const url of PACK_READS) answers[url] = ofPacks;
      login(() => Promise.resolve('unknown'));
      return () => {
        for (const url of [...RELAYED, ...PACK_READS]) {
          if (before[url]) answers[url] = before[url];
          else delete answers[url];
        }
        login(() => Promise.resolve('accepted'));
      };
    }
    const WAYS: [string, Answer, Answer | undefined][] = [
      ['the network is cut', cut, cut],
      ['nothing comes back', hang, hang],
      ['it is stopped behind Apache', stopped, undefined],
      ['another page comes in its place', () => new Response('<title>Welcome</title>'), undefined],
    ];

    const READER = { canRead: true, hasLoki: false };
    /** All that the pages say against a service: the banner, the cards and the cluster map. */
    const blameOf = (s: Snapshot) =>
      [
        ...(troublesOf(s, READER)?.lines.map(({ what }) => what) ?? []),
        ...Object.values(s.reads).map((read) => readRefreshError(read, 'It')),
        leftOutText(s)?.includes('unavailable') ? leftOutText(s) : null,
      ].filter((one) => one !== null);
    const bell = (site: Pick<Site, 'snapshot'>) =>
      site.snapshot().notifications.map((n) => [n.title, n.body]);
    const BBUI_DOWN = ['BBUI does not answer', 'The page shows what it read before.'];
    const fault = () => json({ error: 'BBUI had an internal error' }, 500);

    it.each(WAYS)('tell of BBUI alone, then that it is back: %s', async (_, relay, packs) => {
      const site = opened();
      const { snapshot, snapshots } = site;
      await pass(SECOND);
      const comeBack = lose(site, relay, packs);
      await pass(5 * MINUTE);
      expect(snapshot().bbui).toMatchObject({ onlyErrors: false });
      expect(troublesOf(snapshot(), READER)).toMatchObject({
        intent: 'danger',
        lines: [{ what: 'BBUI has not answered', age: ' for 5 minutes.' }],
      });
      const services = servicesOf(snapshot(), READER);
      expect(services.map(({ state }) => state)).toEqual(Array(5).fill('waiting'));
      for (const { since } of services) expect(since).toBeLessThanOrEqual(START + SECOND);
      expect(bell(site)).toEqual([BBUI_DOWN]);
      const from = snapshots.length;
      comeBack();
      await pass(5 * MINUTE);
      // No service is called down for what BBUI did not answer.
      const since = snapshots.slice(from).filter((s) => s.bbui === null);
      expect(since.flatMap(blameOf)).toEqual([]);
      expect(snapshot().bbui).toBeNull();
      expect(troublesOf(snapshot(), READER)).toBeNull();
      expect(servicesOf(snapshot(), READER).every(({ state }) => state === 'ok')).toBe(true);
      expect(bell(site)).toEqual([
        ['BBUI answers again', expect.stringMatching(/^After [5-7] minutes without an answer\.$/)],
        BBUI_DOWN,
      ]);
    });

    it('never blame a pack for a login that BBUI could not check just before its return', async () => {
      const site = opened();
      const { snapshots, source } = site;
      site.become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      const comeBack = lose(site, stopped);
      await pass(2 * MINUTE);
      // Apache has BBUI again just after it told a read of a pack that it has not.
      site.login(() => {
        setTimeout(() => {
          comeBack();
          void source.store.addNote(['c001'], 'Fan', 'jdoe');
        }, 100);
        return Promise.resolve('unknown');
      });
      await pass(2 * MINUTE);
      const back = snapshots.slice(snapshots.map((s) => s.bbui !== null).lastIndexOf(true) + 1);
      expect(back.length).toBeGreaterThan(10);
      expect(back.flatMap(blameOf)).toEqual([]);
      const isWaiting = (s: Snapshot) =>
        servicesOf(s, READER).some(({ state }) => state === 'waiting');
      expect(back.filter(isWaiting).length).toBeLessThan(5);
    });

    it('do not wait for a login that hangs since before its return', async () => {
      const site = opened();
      const { snapshot } = site;
      await pass(SECOND);
      const comeBack = lose(site, hang, hang);
      site.login(() => new Promise(() => {}));
      await pass(5 * MINUTE);
      const { length } = site.asked;
      comeBack();
      for (let s = 0; s < 60 && snapshot().bbui !== null; s += 1) await pass(SECOND);
      await pass(2 * SECOND);
      expect(site.asked.slice(length)).toEqual(
        expect.arrayContaining([HOSTS, ...Object.values(SUMMARIES)])
      );
    });

    it('do not wait two minutes for a pack that hung with the network', async () => {
      const site = opened();
      const { snapshot } = site;
      site.become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      const comeBack = lose(site, hang, hang);
      // The last login was good when the summaries left.
      site.login(() => Promise.resolve('accepted'));
      await pass(31 * SECOND);
      site.login(() => Promise.resolve('unknown'));
      await pass(MINUTE);
      expect(snapshot().bbui).not.toBeNull();
      comeBack();
      for (let s = 0; s < 60 && snapshot().bbui !== null; s += 1) await pass(SECOND);
      await pass(2 * SECOND);
      expect(troublesOf(snapshot(), READER)).toBeNull();
      expect(servicesOf(snapshot(), READER).every(({ state }) => state === 'ok')).toBe(true);
    });

    it('do not wait two minutes for a pack asked just before its last answer', async () => {
      const site = opened();
      const { answers, asked, snapshot } = site;
      site.become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      const { slurm } = SUMMARIES;
      const times = () => asked.filter((url) => url === slurm).length;
      const well = answers[slurm]!;
      answers[slurm] = hang;
      const before = times();
      for (let s = 0; s < 60 && times() === before; s += 1) await pass(SECOND);
      await pass(2 * SECOND);
      answers[slurm] = well;
      const comeBack = lose(site, hang, hang);
      await pass(50 * SECOND);
      expect(snapshot().bbui).not.toBeNull();
      comeBack();
      for (let s = 0; s < 60 && snapshot().bbui !== null; s += 1) await pass(SECOND);
      await pass(2 * SECOND);
      expect(troublesOf(snapshot(), READER)).toBeNull();
      expect(servicesOf(snapshot(), READER).every(({ state }) => state === 'ok')).toBe(true);
    });

    it('ask the packs one thing at a time each, and two in all, once it is back', async () => {
      const site = opened();
      const { answers, snapshot } = site;
      site.become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      const comeBack = lose(site, stopped);
      await pass(5 * MINUTE);
      comeBack();
      let most = 0;
      const out = new Map<string, number>();
      const mostOf = new Map<string, number>();
      for (const url of PACK_READS.concat(
        SUPERVISION_HOSTS,
        OPERATION_JOBS,
        SLURM_HOSTS,
        SLURM_JOBS
      )) {
        const before = answers[url]!;
        const pack = /\/webui\/(\w+)\//.exec(url)![1]!;
        answers[url] = async (...of) => {
          out.set(pack, (out.get(pack) ?? 0) + 1);
          mostOf.set(pack, Math.max(mostOf.get(pack) ?? 0, out.get(pack)!));
          most = Math.max(
            most,
            [...out.values()].reduce((a, b) => a + b, 0)
          );
          await new Promise((resolve) => setTimeout(resolve, 200));
          out.set(pack, out.get(pack)! - 1);
          return before(...of);
        };
      }
      await pass(20 * SECOND);
      expect(snapshot().bbui).toBeNull();
      expect(most).toBe(2);
      expect([...mostOf.values()]).toEqual(Array(mostOf.size).fill(1));
      expect(mostOf.size).toBe(4);
    });

    it.each([
      ['alerts', 'its first outage', ALERTS, 0],
      ['alerts', 'its second outage', ALERTS, 0],
      ['alerts', 'after one of the service', ALERTS, 0],
      ['supervisionSummary', 'its first outage', SUMMARIES.supervision, 27],
      ['supervisionSummary', 'its second outage', SUMMARIES.supervision, 27],
      ['supervisionSummary', 'after one of the service', SUMMARIES.supervision, 27],
    ] as const)(
      'name no service before it is known that BBUI is what fails: %s, %s',
      async (read, which, url, secondsToNext) => {
        const site = opened();
        const { answers, snapshot } = site;
        const failure = () => snapshot().reads[read].failure;
        await pass(SECOND);
        if (which === 'its second outage') {
          const comeBack = lose(site, cut, cut);
          await pass(2 * MINUTE);
          expect(snapshot().bbui).not.toBeNull();
          comeBack();
          await pass(MINUTE);
          expect(snapshot().bbui).toBeNull();
        }
        if (which === 'after one of the service') {
          const well = answers[url]!;
          answers[url] = down;
          await pass(2 * MINUTE);
          expect(troublesOf(snapshot(), READER)).not.toBeNull();
          answers[url] = well;
          await pass(MINUTE);
          expect(troublesOf(snapshot(), READER)).toBeNull();
        }
        // One failure alone, and BBUI answers the store just after it.
        const board = answers[BOARD];
        answers[BOARD] = async (...of) => {
          await new Promise((resolve) => setTimeout(resolve, 100));
          return board ? board(...of) : of[2]!();
        };
        const before = answers[url]!;
        answers[url] = cut;
        for (let s = 0; s < 60 && failure() === null; s += 1) await pass(SECOND);
        answers[url] = before;
        expect(failure()).toMatchObject({ count: 1 });
        // BBUI is lost a few seconds before the next question.
        await pass(secondsToNext * SECOND);
        lose(site, cut, cut);
        let seconds = 0;
        for (; seconds < 30 && snapshot().bbui === null; seconds += 1) {
          expect(troublesOf(snapshot(), READER)).toBeNull();
          expect(servicesOf(snapshot(), READER).every(({ state }) => state === 'ok')).toBe(true);
          await pass(SECOND);
        }
        // Its second failure came before BBUI was said to be silent.
        expect(failure()!.count).toBeGreaterThan(1);
        expect(seconds).toBeLessThan(30);
      }
    );

    it('do not say how a service is when BBUI goes again before it is asked', async () => {
      const site = opened();
      const { answers, snapshot } = site;
      const alertmanager = () =>
        servicesOf(snapshot(), READER).find(({ name }) => name === 'Alertmanager')!.state;
      await pass(SECOND);
      const comeBack = lose(site, cut, cut);
      await pass(2 * MINUTE);
      comeBack();
      answers[ALERTS] = cut;
      for (let s = 0; s < 60 && snapshot().bbui !== null; s += 1) await pass(SECOND);
      expect(alertmanager()).toBe('waiting');
      await pass(7 * SECOND);
      lose(site, cut, cut);
      let seconds = 0;
      for (; seconds < 30 && snapshot().bbui === null; seconds += 1) {
        expect(alertmanager()).toBe('waiting');
        await pass(SECOND);
      }
      expect(snapshot().reads.alerts.failure!.count).toBeGreaterThan(1);
      expect(seconds).toBeLessThan(30);
    });

    it('tell when BBUI gives errors alone', async () => {
      const site = opened();
      await pass(SECOND);
      const comeBack = lose(site, fault);
      await pass(5 * MINUTE);
      expect(troublesOf(site.snapshot(), READER)!.lines).toMatchObject([
        { what: 'BBUI has given only errors', age: ' for 5 minutes.' },
      ]);
      comeBack();
      await pass(MINUTE);
      expect(bell(site)).toEqual([
        ['BBUI answers again', 'After 5 minutes of errors.'],
        ['BBUI gives only errors', BBUI_DOWN[1]],
      ]);
    });

    it('leave the error of BBUI for one read alone to the banner, with its reason', async () => {
      const site = opened();
      await pass(SECOND);
      site.answers[PENDING] = fault;
      await pass(5 * MINUTE);
      expect(site.snapshot().bbui).toBeNull();
      expect(troublesOf(site.snapshot(), READER)!.lines).toMatchObject([
        { key: 'prometheus answers', what: 'BBUI had an internal error.' },
      ]);
      expect(bell(site)).toEqual([]);
    });

    it('ask everything again as soon as it is back', async () => {
      const site = opened();
      const { asked, snapshot } = site;
      await pass(SECOND);
      const comeBack = lose(site, hang, cut);
      await pass(5 * MINUTE);
      comeBack();
      asked.length = 0;
      // The board is the first that leaves, every 5 s, or after the one that hangs.
      for (let s = 0; s < 120 && snapshot().bbui !== null; s += 1) await pass(SECOND);
      expect(snapshot().bbui).toBeNull();
      await pass(SECOND);
      expect(asked).toEqual(expect.arrayContaining([ALERTS, SILENCES, PENDING, BOARD]));
      expect(servicesOf(snapshot(), READER).slice(3)).toMatchObject([
        { name: 'Alertmanager', state: 'ok' },
        { name: 'Prometheus', state: 'ok' },
      ]);
    });

    it('end with a write that goes through', async () => {
      const site = opened();
      const { source, snapshot, become } = site;
      become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      // Every read fails, and nothing else.
      lose(site, fault);
      await pass(MINUTE);
      expect(snapshot().bbui).not.toBeNull();
      void source.store.addNote(['c001'], 'Fan', 'jdoe');
      // The reads that follow it fail still: one moment of them is no silence.
      await pass(SECOND);
      expect(snapshot().bbui).toBeNull();
    });

    it('tell of it in a hidden tab, where Alertmanager alone is read', async () => {
      const site = opened();
      const { hide } = site;
      await pass(SECOND);
      hide(true);
      const comeBack = lose(site, cut, cut);
      await pass(10 * MINUTE);
      comeBack();
      await pass(MINUTE);
      hide(false);
      await pass(MINUTE);
      expect(bell(site)).toEqual([
        ['BBUI answers again', expect.stringMatching(/^After 1[01] minutes without an answer\.$/)],
        BBUI_DOWN,
      ]);
    });

    it('tell of a service that is down once it is back, and count from there', async () => {
      const site = opened();
      const { answers } = site;
      await pass(SECOND);
      const comeBack = lose(site, stopped);
      await pass(10 * MINUTE);
      comeBack();
      answers[PENDING] = down;
      await pass(MINUTE + 30 * SECOND);
      expect(told(site)).toEqual([DOWN]);
      await pass(2 * MINUTE + 30 * SECOND);
      answers[PENDING] = well;
      await pass(30 * SECOND);
      const [[title, body]] = told(site) as [[string, string]];
      expect(title).toBe('Prometheus answers again');
      expect(body).toMatch(/^After [34] minutes without an answer\.$/);
    });

    it.each<[string, number, (since: number) => number]>([
      // Of a restart, which takes less than three minutes: the same outage.
      ['short', MINUTE, (before) => before],
      ['long', 10 * MINUTE, () => Date.now()],
    ])(
      'never show as well a service down before a %s silence, and count its own failures',
      async (_, ms, sinceOf) => {
        const site = opened();
        const { answers, snapshot, snapshots } = site;
        const prometheus = (s: Snapshot) =>
          servicesOf(s, READER).find(({ id }) => id === 'prometheus')!;
        await pass(SECOND);
        answers[PENDING] = down;
        await pass(5 * MINUTE);
        const { since } = prometheus(snapshot());
        const from = snapshots.length;
        const comeBack = lose(site, cut, cut);
        await pass(ms);
        expect(prometheus(snapshot()).state).toBe('waiting');
        comeBack();
        for (let s = 0; s < 120 && snapshot().bbui !== null; s += 1) await pass(SECOND);
        const atReturn = sinceOf(since!);
        await pass(MINUTE);
        expect(prometheus(snapshot()).state).toBe('down');
        expect(Math.abs(prometheus(snapshot()).since! - atReturn)).toBeLessThan(20 * SECOND);
        expect(new Set(snapshots.slice(from).map((s) => prometheus(s).state))).toEqual(
          new Set(['down', 'waiting'])
        );
      }
    );

    it('end an outage told before only with an answer of the service', async () => {
      const site = opened();
      const { answers } = site;
      await pass(SECOND);
      answers[PENDING] = down;
      await pass(5 * MINUTE);
      const comeBack = lose(site, cut, cut);
      await pass(10 * MINUTE);
      comeBack();
      await pass(MINUTE);
      expect(told(site)).toEqual([DOWN]);
      answers[PENDING] = well;
      await pass(30 * SECOND);
      expect(titles(site)).toEqual(['Prometheus answers again', DOWN[0]]);
    });

    it('still tell of a pack that is stopped behind Apache while BBUI answers', async () => {
      const site = opened();
      await pass(SECOND);
      site.answers[SUMMARIES.slurm] = stopped;
      await pass(3 * MINUTE);
      expect(titles(site)).toEqual(['Slurm does not answer']);
    });
  });

  it('say nothing of a login that is refused', async () => {
    const site = opened();
    const { session, snapshots } = site;
    await pass(SECOND);
    session.refuse();
    await pass(10 * MINUTE);
    expect(snapshots.flatMap((s) => s.notifications)).toEqual([]);
  });

  it('say nothing of what a role that reads less no longer reads', async () => {
    const site = opened({}, liveSite(LIVE_DEFAULTS, browserClock, undefined, new Set(['loki'])));
    const { become, answers } = site;
    become({ user: 'jdoe', role: 'operator' });
    await pass(SECOND);
    answers[AUDIT_LINES] = down;
    await pass(2 * MINUTE);
    expect(titles(site)).toEqual(['Loki does not answer']);
    become({ user: 'jdoe', role: 'viewer' });
    await pass(MINUTE);
    expect(titles(site)).toEqual(['Loki does not answer']);
  });
});

describe('another operator who logs in on the same page', () => {
  const jdoe = { user: 'jdoe', role: 'operator' } as const;
  const alice = { user: 'alice', role: 'operator' } as const;

  async function claimed() {
    const first = liveSite();
    first.become(jdoe);
    const site = opened({}, first);
    await pass(SECOND);
    await Promise.all([site.source.store.claim(['c001'], 'jdoe', false), pass(3 * SECOND)]);
    const { board } = site.snapshot();
    expect([board.me.user, board.claimByHost.get('c001')?.by]).toEqual(['jdoe', 'jdoe']);
    return site;
  }

  // Wherever the board is in its period.
  it.each([0, 3, 7, 9])('has the board as their own at once, %i s later', async (seconds) => {
    const site = await claimed();
    await pass(20 * SECOND + seconds * SECOND);
    site.become(alice);
    await pass(SECOND);
    const { board } = site.snapshot();
    expect(board.me.user).toBe('alice');
    expect(board.claimByHost.get('c001')?.by).toBe('jdoe');
  });

  it('asks for the board once, and not when the session says the same', async () => {
    const site = await claimed();
    await pass(SECOND);
    const before = times(site.asked, BOARD);
    site.become({ ...jdoe });
    expect(times(site.asked, BOARD)).toBe(before);
    site.become(alice);
    site.become({ ...alice });
    await pass(SECOND);
    expect(times(site.asked, BOARD)).toBe(before + 1);
  });
});

describe('a tab hidden for long, whose ticks come once a minute', () => {
  const SLOWED: Clock = { ...browserClock, every: (_, run) => browserClock.every(MINUTE, run) };
  const DOWN = amAlert('NodeDown', { host: 'mg1' });

  async function hiddenForLong() {
    const site = opened({}, liveSite(LIVE_DEFAULTS, SLOWED));
    site.hide(true);
    await pass(25 * SECOND);
    return site;
  }

  it('shows an alert when it is read, and notifies it at the next answer', async () => {
    const { answers, snapshot } = await hiddenForLong();
    expect(snapshot().alerts).toHaveLength(4);
    answers[ALERTS] = () => json([DOWN, ...alerts]);
    await pass(6 * SECOND);
    expect(snapshot().alerts.map((a) => a.name)).toContain('NodeDown');
    expect(snapshot().notifications).toEqual([]);
    await pass(10 * SECOND);
    expect(snapshot().notifications.map((n) => n.title)).toEqual(['NodeDown firing']);
  });

  it('shows on its tile that a source is down when it fails for the second time', async () => {
    const { answers, snapshot } = await hiddenForLong();
    for (const url of [ALERTS, SILENCES]) answers[url] = down;
    await pass(16 * SECOND);
    expect(snapshot().sources.alertmanager.failure).toMatchObject({ kind: 'down', count: 2 });
  });

  it('makes no snapshot of an answer nobody waits for', async () => {
    const { leave, asked, snapshot, snapshots } = await hiddenForLong();
    leave();
    const kept = snapshot();
    snapshots.length = 0;
    asked.length = 0;
    await pass(6 * SECOND);
    expect(times(asked, ALERTS)).toBe(1);
    expect(snapshot()).toBe(kept);
    expect(snapshots).toEqual([]);
  });

  it('calls each listener once, though one leaves and comes back meanwhile', async () => {
    const { source } = await hiddenForLong();
    const gone = vi.fn();
    let heard = 0;
    let leave = () => {};
    let leaveOther = () => {};
    const comeBack = () => {
      heard += 1;
      // Without the limit, a fault here would never end.
      if (heard > 5) return;
      leave();
      leaveOther();
      leave = source.subscribe(comeBack);
    };
    leave = source.subscribe(comeBack);
    leaveOther = source.subscribe(gone);
    await pass(6 * SECOND);
    expect(heard).toBe(1);
    expect(gone).not.toHaveBeenCalled();
  });

  it('ends with the login, though a listener finds it refused as an answer comes', async () => {
    const { source, session, asked, snapshots } = await hiddenForLong();
    source.subscribe(() => session.refuse());
    snapshots.length = 0;
    await pass(6 * SECOND);
    expect(snapshots).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    asked.length = 0;
    await pass(HOUR);
    expect(asked).toEqual([]);
    expect(snapshots).toHaveLength(1);
  });

  it('makes no snapshot of an answer that comes after the refusal', async () => {
    const { answers, session, snapshot } = await hiddenForLong();
    let release = () => {};
    answers[ALERTS] = () => new Promise((resolve) => (release = () => resolve(json([DOWN]))));
    await pass(8 * SECOND);
    const kept = snapshot();
    session.refuse();
    release();
    await pass(2 * MINUTE);
    expect(snapshot()).toBe(kept);
  });
});

describe('a hidden tab', () => {
  it('reads Alertmanager only, and everything once when it shows again', async () => {
    const { asked, hide } = opened();
    await pass(SECOND);
    asked.length = 0;
    hide(true);
    await pass(10 * MINUTE);
    expect(counts(asked)).toEqual([0, 60, 60, 0, 0]);
    asked.length = 0;
    hide(false);
    await pass(0);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
    await pass(9 * SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
  });

  it('tells the time as soon as it shows: the charts are asked up to it', async () => {
    const { hide, snapshot } = opened();
    await pass(SECOND);
    hide(true);
    sleep(2 * HOUR);
    hide(false);
    expect(snapshot().now).toBe(Date.now());
  });

  it('that opens hidden reads the rest when it shows', async () => {
    const site = liveSite();
    site.hide(true);
    const { asked, hide } = opened({}, site);
    await pass(SECOND);
    expect(counts(asked)).toEqual([0, 1, 1, 0, 0]);
    hide(false);
    await pass(0);
    expect(counts(asked)).toEqual([1, 2, 2, 1, 1]);
  });

  it('reads no more than once each time it shows, however fast it changes', async () => {
    const { asked, hide, snapshot } = opened();
    await pass(SECOND);
    asked.length = 0;
    hide(true);
    await pass(300);
    hide(false);
    hide(true);
    await pass(10 * SECOND);
    expect(times(asked, PENDING)).toBeLessThanOrEqual(1);
    expect(snapshot().sources.prometheus.failure).toBeNull();
    expect(snapshot().reads.pending.failure).toBeNull();
  });

  it('reads once when it shows after its timers ran a minute apart', async () => {
    const { asked, hide } = opened();
    await pass(SECOND);
    hide(true);
    await pass(SECOND);
    // A browser slows the timers of a tab hidden for long.
    sleep(MINUTE);
    asked.length = 0;
    hide(false);
    await pass(5 * SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
  });
});

describe('a laptop that slept for two hours', () => {
  it('reads each source once, shows them stale until then, and tells what fired once', async () => {
    const { asked, answers, snapshot, snapshots } = opened();
    await pass(SECOND);
    asked.length = 0;
    snapshots.length = 0;
    const releases: (() => void)[] = [];
    for (const [url, body] of [
      [ALERTS, [...alerts, ...FIVE]],
      [PENDING, promAlerts],
    ] as const) {
      answers[url] = () => new Promise((resolve) => releases.push(() => resolve(json(body))));
    }
    sleep(2 * HOUR);
    await pass(SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
    const woken = snapshots[0]!;
    expect(woken.now).toBeGreaterThan(START + 2 * HOUR);
    for (const id of ['alertmanager', 'prometheus'] as const) {
      expect(woken.now - woken.sources[id].asOf, id).toBeGreaterThan(HOUR);
    }
    for (const release of releases) release();
    await pass(8 * SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
    expect(snapshot().sources.alertmanager.asOf).toBeGreaterThan(START + 2 * HOUR);
    expect(snapshot().notifications.map((n) => n.title)).toEqual([
      'NodeDown: 5 alerts, one notification',
    ]);
  });
});

describe('the states of the hosts, when the packs could not be asked', () => {
  const PACKS = ['supervision', 'operation', 'slurm'] as const;
  type Site = ReturnType<typeof opened>;
  /** The summary of a pack that refreshes every 30 s and has just read all its hosts. */
  const fresh =
    (pack: PackId): Answer =>
    () => {
      const summary = summaryNow(pack);
      const now = Date.now() / 1000;
      const read = Object.entries(summary.hosts).map(([name, h]) => [name, { ...h, as_of: now }]);
      return json({ ...summary, as_of: now, refresh: 30, hosts: Object.fromEntries(read) });
    };
  const FRESH = Object.fromEntries(PACKS.map((pack) => [SUMMARIES[pack], fresh(pack)]));
  const answerAll = ({ answers }: Site, answer: Answer) => {
    for (const pack of PACKS) answers[SUMMARIES[pack]] = answer;
  };
  const statesOf = (s: Snapshot) => s.hosts.map(({ name, packs, fed }) => ({ name, packs, fed }));
  /** How many hosts a pack has gray. */
  const gray = (s: Snapshot, pack: PackId) =>
    s.hosts.filter((h) => h.packs[pack] === 'unknown').length;
  const isGray = (s: Snapshot, pack: PackId) =>
    s.hosts.every((h) => (h.packs[pack] ?? 'unknown') === 'unknown');
  const after =
    (ms: number, answer: Answer): Answer =>
    async (query, signal) => {
      await new Promise((resolve) => setTimeout(resolve, ms));
      return answer(query, signal);
    };

  /** An operator's page, read for a minute. */
  async function read(first: Record<string, Answer> = {}) {
    const site = liveSite();
    site.become({ user: 'jdoe', role: 'operator' });
    const page = opened({ ...FRESH, ...first }, site);
    await pass(MINUTE + SECOND);
    page.snapshots.length = 0;
    return page;
  }

  it('stay until the packs answer, in a tab hidden for five minutes', async () => {
    const site = await read();
    const before = site.snapshot();
    for (const pack of PACKS) expect(gray(before, pack), pack).toBe(0);
    for (const pack of PACKS) site.answers[SUMMARIES[pack]] = after(3 * SECOND, fresh(pack));
    site.hide(true);
    await pass(5 * MINUTE);
    site.hide(false);
    await pass(2 * SECOND);
    // The tile still tells how old the data is.
    expect(site.snapshot().sources.slurm.asOf).toBe(before.sources.slurm.asOf);
    expect(site.snapshot().now - before.sources.slurm.asOf).toBeGreaterThan(5 * MINUTE);
    await pass(10 * SECOND);
    expect(site.snapshot().sources.slurm.asOf).toBeGreaterThan(START + 6 * MINUTE);
    expect(site.snapshots.length).toBeGreaterThan(60);
    for (const s of site.snapshots) expect(statesOf(s)).toEqual(statesOf(before));
  });

  /** Hidden for five minutes, then shown when this pack answers so. */
  async function backTo(pack: PackId, answer: Answer) {
    const site = await read();
    site.hide(true);
    await pass(5 * MINUTE);
    site.answers[SUMMARIES[pack]] = answer;
    site.hide(false);
    return site;
  }

  it.each(PACKS)('turn gray at the second failure in a row after the return: %s', async (pack) => {
    const site = await backTo(pack, down);
    await pass(29 * SECOND);
    for (const s of site.snapshots) expect(gray(s, pack)).toBe(0);
    await pass(2 * SECOND);
    expect(isGray(site.snapshot(), pack)).toBe(true);
    for (const other of PACKS) if (other !== pack) expect(gray(site.snapshot(), other)).toBe(0);
  });

  it.each([
    ...PACKS.map((pack) => [pack, 'a 502', down] as const),
    // Of an Apache that reloads: it leaves the summary as it was.
    ['slurm', 'a 404', absent] as const,
  ])('stay through one failure that an answer follows: %s, %s', async (pack, _, answer) => {
    const site = await backTo(pack, answer);
    await pass(5 * SECOND);
    site.answers[SUMMARIES[pack]] = fresh(pack);
    await pass(MINUTE);
    expect(site.snapshot().sources[pack].asOf).toBeGreaterThan(START + 6 * MINUTE);
    for (const s of site.snapshots) expect(gray(s, pack)).toBe(0);
  });

  it.each<[string, Answer]>([
    ['refuses the account', () => json({ error: 'Forbidden' }, 403)],
    ['refuses the login', refuse],
  ])('turn gray at once for a pack that %s', async (_, answer) => {
    const site = await backTo('slurm', answer);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    await pass(SECOND);
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
  });

  it.each(PACKS)('turn gray when the first read is given up, not later: %s', async (pack) => {
    const site = await read();
    site.answers[SUMMARIES[pack]] = hang;
    site.hide(true);
    await pass(5 * MINUTE);
    site.hide(false);
    await pass(READ_TIMEOUT_MS - SECOND);
    for (const s of site.snapshots) expect(gray(s, pack)).toBe(0);
    await pass(2 * SECOND);
    expect(isGray(site.snapshot(), pack)).toBe(true);
  });

  it('turn gray after the time of one read, when a list that hangs has the summary fail unasked', async () => {
    const site = await read();
    // The list is out when the machine falls asleep, and the summary cannot go before it.
    site.answers[SLURM_HOSTS] = hang;
    await pass(30 * SECOND);
    sleep(2 * HOUR);
    const asked = times(site.asked, SUMMARIES.slurm);
    await pass(READ_TIMEOUT_MS - SECOND);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    await pass(3 * SECOND);
    expect(times(site.asked, SUMMARIES.slurm)).toBe(asked);
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
  });

  it.each([
    ['answers', 0],
    ['fails once, then answers', 1],
  ])(
    'stay when a list had the summary left alone before the pause, and it %s',
    async (_, failures) => {
      const site = await read();
      site.answers[SLURM_HOSTS] = hang;
      await pass(30 * SECOND + READ_TIMEOUT_MS + SECOND);
      // The pack is in its wait, in which its summary was not asked.
      expect(site.snapshot().reads.slurmSummary.failure).toMatchObject({ unasked: true });
      expect(gray(site.snapshot(), 'slurm')).toBe(0);
      site.answers[SLURM_HOSTS] = down;
      let left = failures;
      site.answers[SUMMARIES.slurm] = after(SECOND, (query, signal) =>
        (left-- > 0 ? down : fresh('slurm'))(query, signal)
      );
      site.hide(true);
      await pass(5 * MINUTE);
      site.hide(false);
      await pass(34 * SECOND);
      for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
      expect(left).toBeLessThan(0);
      if (failures === 0) {
        expect(site.snapshot().sources.slurm.asOf).toBeGreaterThan(START + 6 * MINUTE);
      }
    }
  );

  it('turn gray after the time of one read, though the summary waits behind a list', async () => {
    const site = await read({ [SLURM_HOSTS]: hang });
    // The list has hung once, the summary has answered since, and the list is out again.
    await pass(97 * SECOND);
    expect(times(site.asked, SLURM_HOSTS)).toBe(2);
    site.answers[SUMMARIES.slurm] = hang;
    site.snapshots.length = 0;
    sleep(2 * HOUR);
    // The list is given up first, alone, and the summary leaves only then.
    await pass(READ_TIMEOUT_MS - SECOND);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    await pass(3 * SECOND);
    expect(site.snapshot().reads.slurmSummary.failure).toBeNull();
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
  });

  it.each([
    ['30 s', 30 * SECOND, 2],
    // Shorter than a tick.
    ['half a second', SECOND / 2, 70],
  ])(
    'turn gray in looks of %s that never see an answer, and stay so',
    async (_, look, looks) => {
      const site = await read();
      site.answers[SUMMARIES.slurm] = hang;
      const lookAgain = async () => {
        site.hide(true);
        await pass(5 * MINUTE);
        site.hide(false);
        await pass(look);
      };
      await lookAgain();
      for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
      for (let i = 1; i < looks; i++) await lookAgain();
      // Hidden, it does not begin anew.
      site.hide(true);
      site.snapshots.length = 0;
      for (let i = 0; i < 5; i++) await lookAgain();
      expect(site.snapshots.length).toBeGreaterThan(100);
      for (const s of site.snapshots) {
        expect(isGray(s, 'slurm')).toBe(true);
        expect(gray(s, 'operation')).toBe(0);
      }
    },
    HIDDEN_TIMEOUT
  );

  it('are gray at once on return for a pack that was silent before', async () => {
    const site = await read();
    answerAll(site, down);
    await pass(MINUTE);
    for (const pack of PACKS) expect(gray(site.snapshot(), pack), pack).toBe(0);
    answerAll(site, hang);
    site.hide(true);
    await pass(5 * MINUTE);
    site.hide(false);
    for (const pack of PACKS) expect(isGray(site.snapshot(), pack), pack).toBe(true);
  });

  it('stay through a tab hidden again before the first answer', async () => {
    const site = await read();
    const before = statesOf(site.snapshot());
    answerAll(site, hang);
    for (let i = 0; i < 2; i++) {
      site.hide(true);
      await pass(5 * MINUTE);
      site.hide(false);
      await pass(10 * SECOND);
    }
    for (const s of site.snapshots) expect(statesOf(s)).toEqual(before);
    // Two of the three are asked at once: the third is given up after them.
    await pass(2 * READ_TIMEOUT_MS);
    for (const pack of PACKS) expect(isGray(site.snapshot(), pack), pack).toBe(true);
  });

  it('stay after a machine slept two hours, until the packs answer', async () => {
    const site = await read();
    const before = statesOf(site.snapshot());
    for (const pack of PACKS) site.answers[SUMMARIES[pack]] = after(3 * SECOND, fresh(pack));
    sleep(2 * HOUR);
    await pass(10 * SECOND);
    expect(site.snapshot().sources.slurm.asOf).toBeGreaterThan(START + 2 * HOUR);
    for (const s of site.snapshots) expect(statesOf(s)).toEqual(before);
  });

  it('stay when the machine sleeps again before the first answer: a sleep is not a look', async () => {
    const site = await read();
    const before = statesOf(site.snapshot());
    answerAll(site, hang);
    for (let i = 0; i < 2; i++) {
      sleep(2 * HOUR);
      await pass(5 * SECOND);
    }
    expect(site.snapshots.length).toBeGreaterThan(1);
    for (const s of site.snapshots) expect(statesOf(s)).toEqual(before);
  });

  it('stay when another source answers first after the sleep, before any tick', async () => {
    const site = await read();
    const before = statesOf(site.snapshot());
    let release = () => {};
    site.answers[ALERTS] = () => new Promise((resolve) => (release = () => resolve(json(alerts))));
    await pass(10 * SECOND);
    site.snapshots.length = 0;
    sleep(2 * HOUR);
    release();
    await pass(0);
    expect(site.snapshots).toHaveLength(1);
    expect(site.snapshot().now).toBeGreaterThan(START + 2 * HOUR);
    expect(statesOf(site.snapshot())).toEqual(before);
  });

  it.each([
    ['before any tick', 0],
    ['after some ticks', 5 * SECOND],
  ])('stay when an answer from before the sleep comes %s, until a new one', async (_, late) => {
    const site = await read();
    let release = () => {};
    const old = fresh('slurm');
    site.answers[SUMMARIES.slurm] = async (query, signal) => {
      const answer = await old(query, signal);
      return new Promise((resolve) => (release = () => resolve(answer)));
    };
    await pass(30 * SECOND);
    site.answers[SUMMARIES.slurm] = after(3 * SECOND, fresh('slurm'));
    sleep(5 * MINUTE);
    const woken = Date.now();
    await pass(late);
    release();
    await pass(10 * SECOND);
    expect(site.snapshot().sources.slurm.asOf).toBeGreaterThan(woken);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    // The new answer has ended it: from then on the data ages as any other.
    site.answers[SUMMARIES.slurm] = hang;
    await pass(2 * MINUTE);
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
  });

  it('stay when an answer from before a second pause comes after it', async () => {
    const site = await read();
    let release = () => {};
    site.hide(true);
    await pass(5 * MINUTE);
    site.answers[SUMMARIES.slurm] = async (query, signal) => {
      const answer = await fresh('slurm')(query, signal);
      return new Promise((resolve) => (release = () => resolve(answer)));
    };
    site.hide(false);
    await pass(2 * SECOND);
    site.answers[SUMMARIES.slurm] = fresh('slurm');
    sleep(5 * MINUTE);
    const woken = Date.now();
    await pass(2 * SECOND);
    release();
    await pass(MINUTE);
    expect(site.snapshot().sources.slurm.asOf).toBeGreaterThan(woken);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
  });

  it.each([
    ['fails before any tick, and the network is back 8 s after', 0, true],
    ['fails after some ticks, and the network is back 8 s after', 2 * SECOND, true],
    ['fails, until two asked since have failed too', 0, false],
  ])('stay when the question that the sleep cut %s', async (_, late, back) => {
    const site = await read();
    let cut = () => {};
    site.answers[SUMMARIES.slurm] = (query, signal) =>
      new Promise((resolve) => (cut = () => resolve(down(query, signal))));
    await pass(30 * SECOND);
    site.answers[SUMMARIES.slurm] = down;
    sleep(5 * MINUTE);
    await pass(late);
    cut();
    await pass(8 * SECOND - late);
    if (back) site.answers[SUMMARIES.slurm] = fresh('slurm');
    await pass(21 * SECOND);
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    site.snapshots.length = 0;
    await pass(MINUTE);
    if (back) for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    else expect(isGray(site.snapshots[3]!, 'slurm')).toBe(true);
  });

  it('stay when a question from before the sleep is given up on waking, for 35 s at most', async () => {
    // Half a second late, it is given up between two ticks.
    const site = await read({ [SUMMARIES.slurm]: after(SECOND / 2, fresh('slurm')) });
    site.answers[SUMMARIES.slurm] = hang;
    await pass(MINUTE);
    const left = site.requests.filter(({ path }) => path === SUMMARIES.slurm).at(-1)!.at;
    await pass(left + READ_TIMEOUT_MS - Date.now() - 200);
    expect(gray(site.snapshot(), 'slurm')).toBe(0);
    sleep(5 * MINUTE);
    await pass(200);
    site.snapshots.length = 0;
    await pass(READ_TIMEOUT_MS - 2 * SECOND);
    expect(site.snapshot().reads.slurmSummary.failure).toMatchObject({ kind: 'down', count: 2 });
    for (const s of site.snapshots) expect(gray(s, 'slurm')).toBe(0);
    await pass(4 * SECOND);
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
  });

  it('stay when the question that the sleep cut fails, and turn gray when it is refused', async () => {
    for (const [answer, isRefused] of [
      [down, false],
      [refuse, true],
    ] as const) {
      const site = await read();
      let release = () => {};
      site.answers[SUMMARIES.slurm] = (query, signal) =>
        new Promise((resolve) => (release = () => resolve(answer(query, signal))));
      await pass(30 * SECOND);
      answerAll(site, hang);
      sleep(2 * HOUR);
      release();
      await pass(5 * SECOND);
      expect(isGray(site.snapshot(), 'slurm')).toBe(isRefused);
      for (const other of ['supervision', 'operation'] as const) {
        expect(gray(site.snapshot(), other)).toBe(0);
      }
      site.leave();
    }
  });

  it('do not come back for a pack whose data was gray already', async () => {
    // Slurm answers, but its worker has not read the nodes for long.
    const old = summaryNow('slurm');
    const site = await read({ [SUMMARIES.slurm]: () => json(old) });
    await pass(2 * MINUTE);
    expect(isGray(site.snapshot(), 'slurm')).toBe(true);
    site.snapshots.length = 0;
    site.answers[SUMMARIES.slurm] = hang;
    site.hide(true);
    await pass(5 * MINUTE);
    site.hide(false);
    await pass(5 * SECOND);
    for (const s of site.snapshots) expect(isGray(s, 'slurm')).toBe(true);
  });
});

describe('a source that fails', () => {
  it('leaves the others alone and keeps its data: Prometheus down for 40 s', async () => {
    const { answers, snapshot } = opened();
    await pass(SECOND);
    const { alerts: before, sources } = snapshot();
    answers[PENDING] = down;
    await pass(44 * SECOND);
    const after = snapshot();
    expect(after.sources.prometheus).toMatchObject({
      asOf: sources.prometheus.asOf,
      // The time of its tile: the banner says the same.
      failure: {
        kind: 'down',
        message: 'The tool does not answer',
        since: sources.prometheus.asOf,
      },
    });
    expect(after.sources.prometheus.failure!.count).toBeGreaterThanOrEqual(2);
    expect(after.alerts).toBe(before);
    expect(after.sources.alertmanager.failure).toBeNull();
    answers[PENDING] = () => json(promAlerts);
    await pass(16 * SECOND);
    expect(snapshot().sources.prometheus).toMatchObject({ failure: null });
  });

  it('opens on a page that moves when nothing answers', async () => {
    const { snapshot, snapshots } = opened(Object.fromEntries(READS.map((url) => [url, down])));
    await pass(12 * SECOND);
    expect(snapshots.length).toBeGreaterThanOrEqual(2);
    expect(snapshot().now).toBeGreaterThan(START + 5 * SECOND);
    expect(snapshot().alerts).toEqual([]);
    expect(snapshot().reads.inventory.failure).toMatchObject({ count: 1 });
    expect(snapshot().sources.alertmanager).toMatchObject({ asOf: 0, text: '' });
  });

  it('says at once that the host list refuses a good login', async () => {
    const { snapshot, snapshots } = opened({ [HOSTS]: refuse });
    await pass(SECOND);
    const [first] = snapshots.filter((s) => s.reads.inventory.failure !== null);
    expect(outagesOf(first!).map(({ name }) => name)).toEqual(["The cluster's host list"]);
    expect(noDataText({ read: snapshot().reads.inventory, source: 'the host list' })).toBe(
      "The cluster's host list refused a login that BBUI accepts."
    );
  });

  it('says at once that the host list takes too long, which it is not asked again soon', async () => {
    const { snapshot, asked } = opened({ [HOSTS]: hang });
    await pass(READ_TIMEOUT_MS + SECOND);
    expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(["The cluster's host list"]);
    expect(noDataText({ read: snapshot().reads.inventory, source: 'the host list' })).toBe(
      "The cluster's host list took more than 35 seconds."
    );
    await pass(HUNG_WAIT_MS - 2 * SECOND);
    expect(times(asked, HOSTS)).toBe(1);
    await pass(SECOND);
    expect(times(asked, HOSTS)).toBe(2);
  });

  // Either the top level is wrong, which the shape finds, or what is under it, which the trial of
  // the normalizer finds.
  it.each<[string, string, unknown, 'inventory' | 'alerts' | 'silences' | 'pending']>([
    ["The cluster's host list", HOSTS, { hosts: [null] }, 'inventory'],
    ["The cluster's host list", HOSTS, { hosts: 'c017' }, 'inventory'],
    ['Alertmanager', ALERTS, [{ fingerprint: 'x' }], 'alerts'],
    ['Alertmanager', ALERTS, { data: [] }, 'alerts'],
    ['Alertmanager', SILENCES, [{ id: 'x' }], 'silences'],
    [
      'Prometheus',
      PENDING,
      { status: 'success', data: { alerts: [{ state: 'firing' }] } },
      'pending',
    ],
    ['Prometheus', PENDING, { status: 'success', data: {} }, 'pending'],
    ['Prometheus', PENDING, { status: 'success', data: null }, 'pending'],
    // Only the alerts of the rules read the end of a condition, and this one has no text.
    [
      'Prometheus',
      PENDING,
      {
        status: 'success',
        data: {
          alerts: [
            {
              labels: { alertname: 'NodeDown' },
              annotations: {},
              state: 'firing',
              activeAt: '2026-12-23T06:00:00Z',
              keepFiringSince: { toString: 1 },
            },
          ],
        },
      },
      'pending',
    ],
  ])('says that %s cannot be read, and the page goes on: %s %j', async (name, url, body, read) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { answers, snapshot } = opened();
    await pass(SECOND);
    const { [read]: before } = snapshot().reads;
    answers[url] = () => json(body);
    await pass(10 * MINUTE + 6 * SECOND);
    expect(snapshot().reads[read]).toMatchObject({
      failure: { kind: 'unreadable', message: `${name} answered something BBUI cannot read.` },
    });
    expect(snapshot().reads[read].asOf).toBeGreaterThanOrEqual(before.asOf!);
    expect(snapshot().now).toBeGreaterThan(START + 10 * MINUTE);
    expect(snapshot().hosts).toHaveLength(6);
  });
});

describe('the alerts of the rules', () => {
  it('are those Prometheus says, whatever Alertmanager has', async () => {
    const { snapshot, answers } = opened({ [ALERTS]: () => json([]) });
    expect(snapshot().ruleAlerts).toEqual([]);
    answers[PENDING] = () =>
      json(
        together(
          firing(['NodeDown', { host: 'c017' }]),
          pending(['IpmiExporterDown', { host: 'c330' }])
        )
      );
    await pass(16 * SECOND);
    // The list of alerts has no firing one that Alertmanager does not have.
    expect(snapshot().alerts.map((a) => a.name)).toEqual(['IpmiExporterDown']);
    expect(snapshot().ruleAlerts.map((a) => [a.name, a.host, a.state])).toEqual([
      ['IpmiExporterDown', 'c330', 'pending'],
      ['NodeDown', 'c017', 'firing'],
    ]);
  });

  it('keep those the site ignores, flagged, which the list of alerts leaves out', async () => {
    const alerts = {
      ...LIVE_DEFAULTS.alerts,
      ignore: [{ name: 'alertname', op: '=' as const, value: 'Watchdog' }],
    };
    const { snapshot } = opened(
      { [PENDING]: () => json(together(firing(['Watchdog', {}]), pending(['Watchdog', {}]))) },
      liveSite({ ...LIVE_DEFAULTS, alerts })
    );
    await pass(SECOND);
    expect(snapshot().alerts.map((a) => a.name)).not.toContain('Watchdog');
    expect(snapshot().ruleAlerts.map((a) => [a.name, a.ignored])).toEqual([
      ['Watchdog', true],
      ['Watchdog', true],
    ]);
  });

  it('are the same object while Prometheus says the same, in any order', async () => {
    const a = firing(['NodeDown', { host: 'c017' }]);
    const b = firing(['NodeDown', { host: 'c018' }]);
    const { snapshots, answers } = opened({ [PENDING]: () => json(together(a, b)) });
    await pass(SECOND);
    answers[PENDING] = () => json(together(b, a));
    await pass(31 * SECOND);
    const last = snapshots.at(-1)!;
    expect(last.reads.pending.asOf).toBeGreaterThan(snapshots[0]!.reads.pending.asOf!);
    expect(last.ruleAlerts).toHaveLength(2);
    expect(last.ruleAlerts).toBe(snapshots[0]!.ruleAlerts);
  });
});

describe('the alerts that did not reach Alertmanager', () => {
  const LOST = [{ name: 'NodeDown', host: 'c017' }];
  const NODE_DOWN = firing(['NodeDown', { host: 'c017' }]);

  it('are there after two minutes, and leave when they arrive', async () => {
    const { answers, snapshot } = opened({ [PENDING]: () => json(NODE_DOWN) });
    await pass(119 * SECOND);
    expect(snapshot().unreached).toEqual([]);
    await pass(2 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
    answers[ALERTS] = () => json([amAlert('NodeDown', { instance: 'c017:9100' })]);
    await pass(11 * SECOND);
    expect(snapshot().unreached).toEqual([]);
  });

  it('are seen while Alertmanager is down, and never the pending ones', async () => {
    const { snapshot } = opened({ [ALERTS]: down });
    await pass(121 * SECOND);
    expect(snapshot().unreached).toEqual([
      { name: 'DemoHostDown', host: 'c212' },
      { name: 'PrometheusAlertmanagerE2eDeadManSwitch', host: null },
    ]);
  });

  it.each<[string, Answer]>([
    ['refuses them', () => json({ error: 'Forbidden' }, 403)],
    ['rejects the question', () => json({ error: 'Bad request' }, 400)],
    ['has no such path', () => json({ error: 'Not found' }, 404)],
    ['gives nothing BBUI can read', () => json({ data: [] })],
  ])('are not known while Alertmanager %s, and start over after', async (_, wrong) => {
    const { answers, snapshot, snapshots } = opened({
      [ALERTS]: () => json([]),
      [PENDING]: () => json(NODE_DOWN),
    });
    await pass(121 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
    answers[ALERTS] = wrong;
    await pass(21 * SECOND);
    snapshots.length = 0;
    await pass(5 * MINUTE);
    answers[ALERTS] = () => json([]);
    await pass(100 * SECOND);
    for (const s of snapshots) expect(s.unreached).toEqual([]);
    await pass(40 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
  });

  it('are not known when Alertmanager refused the account from the start', async () => {
    const { snapshot } = opened({ [ALERTS]: () => json({ error: 'Forbidden' }, 403) });
    await pass(5 * MINUTE);
    expect(snapshot().unreached).toEqual([]);
  });

  it('stay through one answer that BBUI cannot read', async () => {
    const { answers, snapshot, snapshots } = opened({
      [ALERTS]: () => json([]),
      [PENDING]: () => json(NODE_DOWN),
    });
    await pass(125 * SECOND);
    snapshots.length = 0;
    let bad = 1;
    answers[ALERTS] = () => (bad-- > 0 ? json({ data: [] }) : json([]));
    await pass(MINUTE);
    expect(snapshots.some((s) => s.reads.alerts.failure?.kind === 'unreadable')).toBe(true);
    expect(snapshot().reads.alerts.failure).toBeNull();
    for (const s of snapshots) expect(s.unreached).toEqual(LOST);
  });

  it('are not hidden by a twin that Alertmanager still lists after it resolved', async () => {
    const [root, data] = ['/', '/var'].map((mount) => ({ host: 'c017', mount }));
    const { answers, snapshot, snapshots } = opened({
      [ALERTS]: () => json([amAlert('DiskFull', { ...root!, cluster: 'atlas' })]),
      [PENDING]: () => json(together(firing(['DiskFull', root!]), pending(['DiskFull', data!]))),
    });
    await pass(11 * SECOND);
    answers[ALERTS] = down;
    answers[PENDING] = () => json(firing(['DiskFull', data!]));
    snapshots.length = 0;
    await pass(2 * MINUTE);
    // Pending until it is late: it fires at 15 s.
    for (const s of snapshots) {
      expect(s.alerts.map((a) => [a.labels.mount, a.state])).toContainEqual(['/var', 'pending']);
    }
    await pass(10 * SECOND);
    expect(snapshot().unreached).toEqual([{ name: 'DiskFull', host: 'c017' }]);
    await pass(5 * MINUTE);
    expect(snapshot().unreached).toEqual([{ name: 'DiskFull', host: 'c017' }]);
  });

  it('stay while Alertmanager is down after it answered', async () => {
    const { answers, snapshot, snapshots } = opened({
      [ALERTS]: () => json([]),
      [PENDING]: () => json(NODE_DOWN),
    });
    await pass(125 * SECOND);
    answers[ALERTS] = down;
    snapshots.length = 0;
    await pass(MINUTE);
    expect(snapshot().reads.alerts.failure).toMatchObject({ kind: 'down' });
    for (const s of snapshots) expect(s.unreached).toEqual(LOST);
  });

  it('are one for a name and a host, each reached on its own, silenced or not', async () => {
    const two = firing(
      ['DiskFull', { host: 'c017', mount: '/' }],
      ['DiskFull', { host: 'c017', mount: '/var' }]
    );
    const silenced = (mount: string) => {
      const alert = amAlert('DiskFull', { host: 'c017', mount });
      return { ...alert, status: { ...alert.status, state: 'suppressed', silencedBy: ['x'] } };
    };
    const { answers, snapshot } = opened({ [PENDING]: () => json(two) });
    await pass(121 * SECOND);
    expect(snapshot().unreached).toEqual([{ name: 'DiskFull', host: 'c017' }]);
    answers[ALERTS] = () => json([silenced('/')]);
    await pass(11 * SECOND);
    expect(snapshot().unreached).toEqual([{ name: 'DiskFull', host: 'c017' }]);
    answers[ALERTS] = () => json([silenced('/'), silenced('/var')]);
    await pass(11 * SECOND);
    expect(snapshot().unreached).toEqual([]);
  });

  it('leave out one that the site ignores by a label Prometheus adds for Alertmanager', async () => {
    const { snapshot, snapshots } = opened(
      {
        [PENDING]: () => json(NODE_DOWN),
        [ALERTS]: () => json([amAlert('NodeDown', { host: 'c017', cluster: 'test' })]),
      },
      liveSite({
        ...LIVE_DEFAULTS,
        alerts: {
          ...LIVE_DEFAULTS.alerts,
          ignore: [{ name: 'cluster', op: '=', value: 'test' }],
        },
      })
    );
    await pass(3 * MINUTE);
    expect(snapshot().alerts).toEqual([]);
    for (const s of snapshots) expect(s.unreached).toEqual([]);
  });

  it('are told apart by their instance when their machines are not in the inventory', async () => {
    const [first, second] = ['sw1:9116', 'sw2:9116'];
    const { snapshot } = opened({
      [PENDING]: () =>
        json(firing(['TargetDown', { instance: first }], ['TargetDown', { instance: second }])),
      [ALERTS]: () => json([amAlert('TargetDown', { instance: first })]),
    });
    await pass(121 * SECOND);
    expect(snapshot().unreached).toEqual([{ name: 'TargetDown', host: null }]);
  });

  it('leave out what the site ignores', async () => {
    const { snapshot } = opened(
      { [PENDING]: () => json(NODE_DOWN) },
      liveSite({
        ...LIVE_DEFAULTS,
        alerts: {
          ...LIVE_DEFAULTS.alerts,
          ignore: [{ name: 'alertname', op: '=', value: 'NodeDown' }],
        },
      })
    );
    await pass(3 * MINUTE);
    expect(snapshot().unreached).toEqual([]);
  });

  it('keep their time when the inventory changes their host', async () => {
    const { answers, snapshot } = opened({
      [HOSTS]: down,
      [PENDING]: () => json(firing(['PrometheusDown', { instance: 'prometheus:9090' }])),
    });
    await pass(100 * SECOND);
    answers[HOSTS] = () => json(hosts);
    await pass(21 * SECOND);
    expect(snapshot().unreached).toEqual([{ name: 'PrometheusDown', host: null }]);
  });

  it('start over once Prometheus has been silent for three periods', async () => {
    const { answers, snapshot, snapshots } = opened({ [PENDING]: () => json(NODE_DOWN) });
    await pass(121 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
    // Its last answer is of 2 min: 44 s later it still counts, 46 s later no more.
    answers[PENDING] = down;
    await pass(40 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
    await pass(10 * SECOND);
    expect(snapshot().unreached).toEqual([]);
    answers[PENDING] = () => json(NODE_DOWN);
    snapshots.length = 0;
    await pass(110 * SECOND);
    for (const s of snapshots) expect(s.unreached).toEqual([]);
    await pass(30 * SECOND);
    expect(snapshot().unreached).toEqual(LOST);
  });

  it('are none when a tab shows after ten minutes, before and after Prometheus answers', async () => {
    const { answers, snapshot, snapshots, hide } = opened({
      [ALERTS]: () => json([amAlert('NodeDown', { host: 'c017' })]),
      [PENDING]: () => json(NODE_DOWN),
    });
    await pass(SECOND);
    hide(true);
    snapshots.length = 0;
    await pass(MINUTE);
    answers[ALERTS] = () => json([]);
    await pass(9 * MINUTE);
    let release = () => {};
    answers[PENDING] = () => new Promise((resolve) => (release = () => resolve(json(firing()))));
    hide(false);
    await pass(3 * SECOND);
    expect(snapshot().alerts).toEqual([]);
    release();
    await pass(3 * SECOND);
    expect(snapshot().reads.pending.asOf).toBeGreaterThan(START + 10 * MINUTE);
    for (const s of snapshots) expect(s.unreached).toEqual([]);
  });

  it('start over after a time with nobody to look', async () => {
    const { source, snapshot, leave } = opened({ [PENDING]: () => json(NODE_DOWN) });
    await pass(MINUTE);
    leave();
    await pass(10 * MINUTE);
    source.subscribe(() => {});
    await pass(10 * SECOND);
    expect(snapshot().unreached).toEqual([]);
  });
});

describe('an alert that goes from pending to firing', () => {
  const HOST = { host: 'c017' };
  const PENDING_ONE = pending(['NodeDown', HOST]);
  const FIRING_ONE = firing(['NodeDown', HOST]);
  // With the external label that Prometheus adds for Alertmanager.
  const REACHED = amAlert('NodeDown', { ...HOST, cluster: 'atlas' });
  const states = (s: Snapshot) => s.alerts.map((a) => a.state);

  /** A site where the alert is pending, `after` some time: Alertmanager reads at 10 s, 20 s... */
  async function pendingFor(after: number) {
    const site = opened({ [ALERTS]: () => json([]), [PENDING]: () => json(PENDING_ONE) });
    await pass(after);
    expect(states(site.snapshot())).toEqual(['pending']);
    site.snapshots.length = 0;
    return site;
  }

  it.each([
    // Prometheus reads at 15 s, 30 s...
    ['Prometheus', 11 * SECOND],
    ['Alertmanager', 16 * SECOND],
  ])('is there once in every snapshot, %s read first', async (_, after) => {
    const { answers, snapshot, snapshots } = await pendingFor(after);
    answers[ALERTS] = () => json([REACHED]);
    answers[PENDING] = () => json(FIRING_ONE);
    await pass(MINUTE);
    for (const s of snapshots) expect(s.alerts, String(s.now - START)).toHaveLength(1);
    expect(snapshot().alerts[0]).toMatchObject({ fp: REACHED.fingerprint, state: 'firing' });
    expect(snapshot().notifications.map((n) => n.title)).toEqual(['NodeDown firing']);
  });

  it('is listed as pending until Alertmanager has it', async () => {
    const { answers, snapshot } = await pendingFor(11 * SECOND);
    const [before] = snapshot().alerts;
    answers[PENDING] = () => json(FIRING_ONE);
    await pass(5 * SECOND);
    expect(snapshot().reads.pending.asOf).toBe(START + 15 * SECOND);
    expect(snapshot().alerts).toEqual([before]);
  });

  it('is gone with no event when it resolves before it fires', async () => {
    const { answers, snapshot } = await pendingFor(11 * SECOND);
    answers[PENDING] = () => json(firing());
    await pass(MINUTE);
    expect(snapshot()).toMatchObject({ alerts: [], events: [], notifications: [] });
  });

  it('does not come back as pending when it resolves before Prometheus answers again', async () => {
    const { answers, snapshot, snapshots } = await pendingFor(16 * SECOND);
    answers[ALERTS] = () => json([REACHED]);
    answers[PENDING] = hang;
    await pass(10 * SECOND);
    expect(states(snapshot())).toEqual(['firing']);
    snapshots.length = 0;
    answers[ALERTS] = () => json([]);
    await pass(5 * SECOND);
    expect(snapshot().reads.pending.asOf).toBe(START + 15 * SECOND);
    expect(snapshot().alerts).toEqual([]);
    for (const s of snapshots) expect(states(s)).not.toContain('pending');
    // Alertmanager can have restarted, and Prometheus does not say.
    expect(snapshot().events.map((e) => e.kind)).toEqual(['Firing']);
    await pass(2 * MINUTE);
    expect(snapshot().events.map((e) => e.kind)).toEqual(['Resolved', 'Firing']);
  });

  it('is told of once when Alertmanager restarts, and resolves when Prometheus says so', async () => {
    const { answers, snapshot } = await pendingFor(16 * SECOND);
    answers[ALERTS] = () => json([REACHED]);
    answers[PENDING] = () => json(FIRING_ONE);
    await pass(MINUTE);
    answers[ALERTS] = () => json([]);
    await pass(20 * SECOND);
    expect(snapshot().alerts).toEqual([]);
    answers[ALERTS] = () => json([REACHED]);
    await pass(MINUTE);
    expect(states(snapshot())).toEqual(['firing']);
    expect(snapshot().events.map((e) => e.kind)).toEqual(['Firing']);
    expect(snapshot().notifications).toHaveLength(1);
    answers[ALERTS] = () => json([]);
    answers[PENDING] = () => json(firing());
    await pass(30 * SECOND);
    expect(snapshot().events.map((e) => e.kind)).toEqual(['Resolved', 'Firing']);
  });

  it('is listed again when Prometheus says, later, that it is pending again', async () => {
    const { answers, snapshot } = await pendingFor(16 * SECOND);
    answers[ALERTS] = () => json([REACHED]);
    await pass(5 * SECOND);
    expect(states(snapshot())).toEqual(['firing']);
    answers[ALERTS] = () => json([]);
    await pass(25 * SECOND);
    expect(states(snapshot())).toEqual(['pending']);
  });

  it('tells nothing when a silence holds it from the start', async () => {
    const { answers, snapshot } = await pendingFor(11 * SECOND);
    answers[PENDING] = () => json(FIRING_ONE);
    answers[ALERTS] = () =>
      json([{ ...REACHED, status: { ...REACHED.status, state: 'suppressed', silencedBy: ['x'] } }]);
    await pass(MINUTE);
    expect(states(snapshot())).toEqual(['silenced']);
    expect(snapshot()).toMatchObject({ events: [], notifications: [] });
  });

  it('is told apart from its twin on the same host, which was firing', async () => {
    const [root, data] = ['/', '/var'].map((mountpoint) => ({ ...HOST, mountpoint }));
    const { answers, snapshot, snapshots } = opened({
      [ALERTS]: () => json([amAlert('DiskFull', root!)]),
      [PENDING]: () => json(together(firing(['DiskFull', root!]), pending(['DiskFull', data!]))),
    });
    await pass(11 * SECOND);
    snapshots.length = 0;
    answers[PENDING] = () => json(firing(['DiskFull', root!], ['DiskFull', data!]));
    await pass(5 * SECOND);
    answers[ALERTS] = () => json([amAlert('DiskFull', root!), amAlert('DiskFull', data!)]);
    await pass(MINUTE);
    for (const s of snapshots) {
      expect(s.alerts.map((a) => a.labels.mountpoint).sort()).toEqual(['/', '/var']);
    }
    expect(states(snapshot())).toEqual(['firing', 'firing']);
  });

  it('is not the one whose labels are a part of its own', async () => {
    const bmc = { ...HOST, collector: 'bmc' };
    const { answers, snapshot } = opened({
      [ALERTS]: () => json([amAlert('IpmiDown', bmc)]),
      [PENDING]: () => json(together(pending(['IpmiDown', HOST]), firing(['IpmiDown', bmc]))),
    });
    await pass(SECOND);
    expect(states(snapshot())).toEqual(['firing', 'pending']);
    // The external labels do not hide which is which.
    answers[ALERTS] = () => json([amAlert('IpmiDown', { ...bmc, cluster: 'atlas' })]);
    await pass(11 * SECOND);
    expect(states(snapshot())).toEqual(['firing', 'pending']);
  });

  it('stays through a severity that fires beside it', async () => {
    const warning = { ...HOST, severity: 'warning' };
    const { snapshot } = opened({
      [ALERTS]: () => json([amAlert('LoadHigh', warning)]),
      [PENDING]: () => json(together(firing(['LoadHigh', warning]), pending(['LoadHigh', HOST]))),
    });
    await pass(SECOND);
    expect(snapshot().alerts.map((a) => [a.severity, a.state])).toEqual([
      ['warning', 'firing'],
      ['critical', 'pending'],
    ]);
  });

  it('is found by its name and host when the site changes its labels on the way', async () => {
    const { answers, snapshot, snapshots } = await pendingFor(11 * SECOND);
    answers[PENDING] = () => json(FIRING_ONE);
    answers[ALERTS] = () => json([amAlert('NodeDown', { instance: 'c017:9100' })]);
    await pass(3 * MINUTE);
    for (const s of snapshots) expect(s).toMatchObject({ unreached: [], alerts: [{}] });
    expect(states(snapshot())).toEqual(['firing']);
  });

  it.each<[string, Answer]>([
    ['never gets it', () => json([])],
    ['is down', down],
  ])('is pending two minutes, then late, when Alertmanager %s', async (_, answer) => {
    const { answers, snapshot, snapshots } = await pendingFor(11 * SECOND);
    answers[PENDING] = () => json(FIRING_ONE);
    answers[ALERTS] = answer;
    // It fires at 15 s.
    await pass(123 * SECOND);
    expect(states(snapshot())).toEqual(['pending']);
    await pass(3 * SECOND);
    expect(snapshot().alerts).toEqual([]);
    expect(snapshot().unreached).toEqual([{ name: 'NodeDown', host: 'c017' }]);
    await pass(MINUTE);
    for (const s of snapshots) expect(s.alerts.length + s.unreached.length).toBe(1);
  });

  it('leaves after two minutes when Alertmanager refuses its alerts', async () => {
    const { answers, snapshot } = await pendingFor(11 * SECOND);
    answers[PENDING] = () => json(FIRING_ONE);
    answers[ALERTS] = () => json({ error: 'Forbidden' }, 403);
    await pass(2 * MINUTE);
    expect(states(snapshot())).toEqual(['pending']);
    await pass(10 * SECOND);
    expect(snapshot()).toMatchObject({ alerts: [], unreached: [] });
  });

  it('is never pending when it fired before the page opened', async () => {
    const { snapshots } = opened({ [ALERTS]: hang, [PENDING]: () => json(FIRING_ONE) });
    await pass(MINUTE);
    expect(snapshots.length).toBeGreaterThan(5);
    for (const s of snapshots) expect(s.alerts).toEqual([]);
  });

  it('is found among a thousand of its name without comparing each with each', async () => {
    const names = Array.from({ length: 1_000 }, (_, i) => ({ instance: `sw${i}:9116` }));
    let looks = 0;
    const counted = (labels: Record<string, string>) => {
      const all = { alertname: 'TargetDown', severity: 'critical', ...labels };
      return new Proxy(all, { get: (of, name) => ((looks += 1), Reflect.get(of, name)) });
    };
    const part = <T>(data: T) => ({ data, at: START, failure: null });
    const [am] = alerts as unknown as [AmAlertV2];
    const arrivals = createArrivals(DEFAULT_ALERT_RULES);
    const { data } = pending(...names.map((n): [string, typeof n] => ['TargetDown', n]));
    const { pending: left } = arrivals(
      part({ status: 'success' as const, data }),
      part(names.map((n) => ({ ...am, labels: counted({ ...n, cluster: 'atlas' }) }))),
      null,
      START
    );
    expect(left.data?.data.alerts).toEqual([]);
    expect(looks).toBeLessThan(50 * names.length);
  });
});

describe('who listens', () => {
  it('subscribes, leaves and subscribes again, as StrictMode does: one read each', async () => {
    const { source, asked } = liveSite();
    source.subscribe(() => {})();
    const leave = source.subscribe(() => {});
    source.subscribe(() => {});
    leave();
    await pass(5 * SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
  });

  it('stops the reads when nobody is left, and finds the data when someone is back', async () => {
    const { source, asked, leave, snapshot, watchedTab } = opened();
    await pass(SECOND);
    leave();
    await pass(SECOND);
    expect(vi.getTimerCount()).toBe(0);
    expect(watchedTab()).toBe(false);
    asked.length = 0;
    await pass(HOUR);
    expect(asked).toEqual([]);
    const heard = vi.fn();
    source.subscribe(heard);
    expect(snapshot().hosts).toHaveLength(6);
    await pass(SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
    // With the first answer, then with the others, then at the tick.
    expect(heard).toHaveBeenCalledTimes(3);
    expect(snapshot().now).toBe(START + HOUR + 3 * SECOND);
  });
});

describe('the alert rules', () => {
  /** A site whose rules someone reads, and nothing else. */
  function rulesOpened(site = liveSite()) {
    const heard = vi.fn();
    return {
      ...site,
      heard,
      leave: site.source.rules.subscribe(heard),
      get: site.source.rules.get,
    };
  }

  it('are not read for the snapshot', async () => {
    const { asked, source } = opened();
    await pass(HOUR);
    expect(times(asked, RULES)).toBe(0);
    expect(source.rules.get()).toEqual({ data: null, at: null, failure: null });
  });

  it('are read once a minute while someone listens, and the last answer is kept', async () => {
    const { asked, urls, source, heard, leave, get } = rulesOpened();
    const leaveOther = source.rules.subscribe(() => {});
    await pass(0);
    expect(urls()).toEqual([`${RULES}?type=alert&exclude_alerts=true`]);
    expect(heard).toHaveBeenCalledTimes(1);
    const first = get();
    expect(first).toMatchObject({ at: START, failure: null });
    expect(first.data!.map((r) => r.name)).toContain('HostOutOfMemory');
    await pass(59 * SECOND);
    expect(get()).toBe(first);
    await pass(SECOND);
    expect(times(asked, RULES)).toBe(2);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(get()).not.toBe(first);
    expect(get().at).toBe(START + MINUTE);

    leave();
    await pass(MINUTE);
    expect(times(asked, RULES)).toBe(3);
    expect(heard).toHaveBeenCalledTimes(2);
    leaveOther();
    const kept = get();
    await pass(HOUR);
    expect(times(asked, RULES)).toBe(3);
    expect(get()).toBe(kept);
    expect(vi.getTimerCount()).toBe(0);
    source.rules.subscribe(() => {});
    expect(get()).toBe(kept);
    await pass(0);
    expect(times(asked, RULES)).toBe(4);
  });

  it('are flagged when the site ignores their alerts', async () => {
    const alerts = {
      ...LIVE_DEFAULTS.alerts,
      ignore: [{ name: 'alertname', op: '=' as const, value: 'HostOutOfMemory' }],
    };
    const { get } = rulesOpened(liveSite({ ...LIVE_DEFAULTS, alerts }));
    await pass(0);
    const ignored = get().data!.filter((r) => r.ignored);
    expect([...new Set(ignored.map((r) => r.name))]).toEqual(['HostOutOfMemory']);
    expect(get().data!.length).toBeGreaterThan(ignored.length);
  });

  it('start no other read, and make no snapshot', async () => {
    const { asked, source, hide } = rulesOpened();
    const snapshot = source.getSnapshot();
    await pass(10 * SECOND);
    hide(true);
    hide(false);
    await pass(10 * SECOND);
    expect(counts(asked)).toEqual([0, 0, 0, 0, 0]);
    expect(source.getSnapshot()).toBe(snapshot);
  });

  it('go on when the snapshot has nobody left, whose reads stop, and the other way round', async () => {
    const { asked, source, leave, snapshots } = opened();
    const leaveRules = source.rules.subscribe(() => {});
    await pass(SECOND);
    leave();
    await pass(SECOND);
    asked.length = 0;
    snapshots.length = 0;
    await pass(MINUTE);
    expect(asked).toEqual([RULES]);
    expect(snapshots).toEqual([]);
    source.subscribe(() => {});
    leaveRules();
    await pass(SECOND);
    expect(counts(asked)).toEqual([1, 1, 1, 1, 1]);
    asked.length = 0;
    await pass(5 * MINUTE);
    expect(times(asked, RULES)).toBe(0);
    expect(times(asked, ALERTS)).toBe(30);
  });

  it('are read once when who listens leaves and comes back, as StrictMode does', async () => {
    const { asked, source, leave } = rulesOpened();
    leave();
    source.rules.subscribe(() => {});
    await pass(5 * SECOND);
    expect(times(asked, RULES)).toBe(1);
  });

  it('are not read while the tab is hidden, and are when it shows if someone still listens', async () => {
    const { asked, hide, leave, source } = rulesOpened();
    await pass(SECOND);
    asked.length = 0;
    hide(true);
    source.rules.subscribe(() => {})();
    await pass(10 * MINUTE);
    expect(asked).toEqual([]);
    hide(false);
    await pass(0);
    expect(asked).toEqual([RULES]);
    hide(true);
    leave();
    hide(false);
    await pass(10 * MINUTE);
    expect(asked).toEqual([RULES]);
  });

  it('are read at once after the machine slept', async () => {
    const { asked } = rulesOpened();
    await pass(5 * SECOND);
    asked.length = 0;
    sleep(2 * HOUR);
    await pass(SECOND);
    expect(asked).toEqual([RULES]);
  });

  it('keep their data when a read fails, and say so', async () => {
    const { answers, heard, get } = rulesOpened();
    await pass(0);
    const { data } = get();
    answers[RULES] = down;
    await pass(MINUTE);
    expect(heard).toHaveBeenCalledTimes(2);
    expect(get()).toMatchObject({
      at: START,
      failure: { kind: 'down', message: 'The tool does not answer' },
    });
    expect(get().data).toBe(data);
  });

  it('are read at once on refresh, after a failure too, and not twice', async () => {
    const { answers, asked, source, get } = rulesOpened();
    const good = answers[RULES]!;
    answers[RULES] = down;
    await pass(SECOND);
    expect(get()).toMatchObject({ data: null, failure: { count: 1 } });
    answers[RULES] = good;
    source.rules.refresh();
    source.rules.refresh();
    await pass(0);
    expect(times(asked, RULES)).toBe(2);
    expect(get()).toMatchObject({ at: START + SECOND, failure: null });
  });

  it('are not read by a refresh when nobody listens', async () => {
    const { asked, source } = liveSite();
    source.rules.refresh();
    await pass(SECOND);
    expect(asked).toEqual([]);
  });

  it.each([
    [{ status: 'success', data: {} }],
    [
      {
        status: 'success',
        data: { groups: [{ rules: [{ type: 'alerting', name: 'NodeDown' }] }] },
      },
    ],
  ])('that cannot be read are a failure of this read alone: %j', async (body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { source, snapshot } = opened({ [RULES]: () => json(body) });
    source.rules.subscribe(() => {});
    await pass(SECOND);
    expect(source.rules.get()).toMatchObject({
      data: null,
      failure: {
        kind: 'unreadable',
        message: 'Prometheus answered something BBUI cannot read.',
      },
    });
    expect(snapshot().sources.prometheus).toMatchObject({ failure: null });
  });

  it('end with the login, for good', async () => {
    const { answers, asked, source, session, get, hide, watchedTab } = rulesOpened();
    source.subscribe(() => {});
    await pass(SECOND);
    const kept = get();
    answers[RULES] = refuse;
    await pass(MINUTE);
    expect(session.refused()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(watchedTab()).toBe(false);
    asked.length = 0;
    source.rules.subscribe(() => {});
    hide(true);
    hide(false);
    await pass(HOUR);
    expect(asked).toEqual([]);
    expect(get()).toBe(kept);
  });
});

describe('a login that is refused', () => {
  const range = { metric: 'cpu', host: 'c017', start: 0, end: 60_000, stepMs: 5_000 } as const;

  it.each<[string, (site: ReturnType<typeof opened>) => void]>([
    ['by the session itself', ({ session }) => session.refuse()],
    ['on the alerts', ({ answers }) => (answers[ALERTS] = refuse)],
    ['on the silences', ({ answers }) => (answers[SILENCES] = refuse)],
    ["on Prometheus' alerts", ({ answers }) => (answers[PENDING] = refuse)],
    [
      'by /me, before the host list',
      ({ login, session, hide }) => {
        login(() =>
          Promise.resolve().then(() => {
            session.refuse();
            return 'refused';
          })
        );
        // The last answer of /me is too old to be taken for this one.
        sleep(LOGIN_FRESH_MS + SECOND);
        hide(true);
        hide(false);
      },
    ],
    [
      'on the GPUs',
      ({ answers, hide }) => {
        answers[QUERY] = refuse;
        hide(true);
        hide(false);
      },
    ],
    [
      'on a query of a page',
      ({ answers, source }) => {
        answers[RANGE] = refuse;
        source.queryRange(range).catch(() => {});
      },
    ],
  ])('%s stops everything, and the snapshot stays', async (_, happens) => {
    const site = opened();
    const { asked, answers, snapshot, source, hide, session, watchedTab } = site;
    await pass(SECOND);
    happens(site);
    await pass(16 * SECOND);
    expect(session.refused()).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(watchedTab()).toBe(false);
    const kept = snapshot();
    expect(kept.hosts).toHaveLength(6);
    expect(kept.sources.alertmanager.failure).toBeNull();
    asked.length = 0;
    for (const url of [...READS, RANGE]) answers[url] = () => json([]);
    hide(true);
    hide(false);
    source.subscribe(() => {});
    await expect(source.queryRange(range)).rejects.toThrow(LoginRefused);
    await expect(source.queryGpus({ host: 'g042', start: 0, end: 1 })).rejects.toThrow(
      LoginRefused
    );
    await pass(HOUR);
    expect(asked).toEqual([]);
    expect(snapshot()).toBe(kept);
  });

  it('ends the reads and the queries in flight, which are no failure', async () => {
    const { answers, snapshot, source, session } = opened();
    await pass(SECOND);
    const kept = snapshot();
    answers[ALERTS] = hang;
    answers[RANGE] = hang;
    const asking = source.queryRange(range);
    const ended = expect(asking).rejects.toThrow(LoginRefused);
    await pass(9 * SECOND + 500);
    session.refuse();
    await ended;
    expect(snapshot().alerts).toBe(kept.alerts);
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('the logs', () => {
  const ALL = {
    host: '',
    group: '',
    rack: '',
    unit: '',
    levels: [],
    contains: '',
    windowMs: 30 * MINUTE,
    limit: 1000,
  };
  const REFUSED = 'Your account cannot read Loki.';
  const never = new AbortController().signal;
  const siteWith = (...tools: OptionalTool[]) =>
    liveSite(LIVE_DEFAULTS, browserClock, undefined, new Set(tools));
  function openedBy(role: Role, first: Record<string, Answer> = {}, site = siteWith('loki')) {
    site.become({ user: 'jdoe', role });
    return opened(first, site);
  }
  /** What the pages asked: the packs' actions are read beside, for every operator. */
  const asksLoki = (urls: string[]) =>
    urls.filter((url) => url.includes('relay/loki/') && !url.includes('AUDIT'));

  it('are read for an operator, with the names of their units', async () => {
    const { source, urls } = openedBy('operator');
    const lines = await source.queryLogs(ALL, never);
    expect(lines.map(({ host, unit }) => [host, unit])).toEqual([
      ['c017', 'kernel'],
      ['mg1', 'slurmctld'],
      ['c017', 'kernel'],
      ['mg1', 'slurmctld'],
    ]);
    expect(await source.queryLogUnits(never)).toEqual(['kernel', 'sshd']);
    expect(asksLoki(urls())).toEqual([
      `${LOG_LINES}?query=%7Bjob%3D%22syslog%22%7D&since=1800s&limit=1000`,
      `${LOG_UNITS}?query=%7Bjob%3D%22syslog%22%7D&since=604800s`,
    ]);
  });

  it('of a rack are those of its hosts, once the host list has answered', async () => {
    const inRack = (host: string, rack: string) => ({ host, group: 'fn_compute', groups: [rack] });
    const list = [
      inRack('c001', 'rack_r05'),
      inRack('c002', 'rack_r06'),
      inRack('c003', 'rack_r05'),
    ];
    const { source, urls } = openedBy('operator', { [HOSTS]: () => json({ hosts: list }) });
    const rack = { ...ALL, rack: 'r05' };
    await expect(source.queryLogs(rack, never)).rejects.toThrow(
      'No answer yet from the host list.'
    );
    expect(asksLoki(urls())).toEqual([]);
    await pass(SECOND);
    await source.queryLogs(rack, never);
    const [asked] = asksLoki(urls());
    expect(new URLSearchParams(asked!.split('?')[1]).get('query')).toBe(
      '{job="syslog", host=~"c001|c003"}'
    );
  });

  it('of a group are those of its hosts, once the host list has answered', async () => {
    const { source, urls } = openedBy('operator');
    const group = { ...ALL, group: 'fn_compute' };
    await expect(source.queryLogs(group, never)).rejects.toThrow(
      'No answer yet from the host list.'
    );
    expect(asksLoki(urls())).toEqual([]);
    await pass(SECOND);
    await source.queryLogs(group, never);
    const [asked] = asksLoki(urls());
    const names = hosts.hosts.filter((h) => h.group === 'fn_compute').map((h) => h.host);
    expect(names).toHaveLength(4);
    expect(new URLSearchParams(asked!.split('?')[1]).get('query')).toBe(
      `{job="syslog", host=~"${names.join('|')}"}`
    );
  });

  it("give Loki's own words for a query it refuses", async () => {
    const said = 'the query time range exceeds the limit (query length: 1000h, limit: 721h)';
    const { source } = openedBy('operator', {
      [LOG_LINES]: () => new Response(`${said}\n`, { status: 400 }),
    });
    await expect(source.queryLogs(ALL, never)).rejects.toThrow(
      expect.objectContaining({ kind: 'rejected', message: said })
    );
  });

  it('are followed for an operator, until the reader leaves or the tab hides', async () => {
    const { source, asked, hide } = openedBy('operator');
    const heard: string[][] = [];
    const stop = source.tailLogs(ALL, {
      onLines: (lines) => heard.push(lines.map((l) => l.host!)),
      onError: () => {},
    });
    await pass(20 * SECOND);
    expect(times(asked, LOG_LINES)).toBe(4);
    // The fixture gives the same lines each time.
    expect(heard).toEqual([['c017', 'mg1', 'c017', 'mg1']]);
    hide(true);
    await pass(MINUTE);
    expect(times(asked, LOG_LINES)).toBe(4);
    hide(false);
    await pass(0);
    expect(times(asked, LOG_LINES)).toBe(5);
    stop();
    await pass(MINUTE);
    expect(times(asked, LOG_LINES)).toBe(5);
  });

  it('keep the source running while they are followed', async () => {
    const { source, asked, leave } = openedBy('operator');
    const stop = source.tailLogs(ALL, { onLines: () => {}, onError: () => {} });
    leave();
    asked.length = 0;
    await pass(MINUTE);
    expect(times(asked, SUMMARIES.supervision)).toBeGreaterThan(0);
    stop();
    await pass(SECOND);
    asked.length = 0;
    await pass(MINUTE);
    expect(asked).toEqual([]);
  });

  it("are no longer followed for a login that becomes a viewer's", async () => {
    const { source, urls, become } = openedBy('operator');
    const heard = vi.fn();
    source.tailLogs(ALL, { onLines: heard, onError: heard });
    become({ user: 'jdoe', role: 'viewer' });
    source.tailLogs(ALL, { onLines: heard, onError: heard });
    await pass(MINUTE);
    expect(asksLoki(urls())).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });

  it('are refused to a viewer, and nothing is sent', async () => {
    const { source, urls } = openedBy('viewer');
    await pass(MINUTE);
    await expect(source.queryLogs(ALL, never)).rejects.toThrow(REFUSED);
    await expect(source.queryLogUnits(never)).rejects.toThrow(REFUSED);
    expect(asksLoki(urls())).toEqual([]);
  });

  it("stop with a login that becomes a viewer's, and are back with an operator's", async () => {
    const { source, answers, become, requests } = openedBy('operator', { [LOG_LINES]: hang });
    const ended = expect(source.queryLogs(ALL, never)).rejects.toThrow(REFUSED);
    await pass(SECOND);
    become({ user: 'jdoe', role: 'viewer' });
    await ended;
    await pass(SECOND);
    expect(requests.at(-1)!.out).not.toContain(LOG_LINES);
    answers[LOG_LINES] = () =>
      json({ status: 'success', data: { resultType: 'streams', result: [] } });
    await expect(source.queryLogs(ALL, never)).rejects.toThrow(REFUSED);
    become({ user: 'jdoe', role: 'operator' });
    expect(await source.queryLogs(ALL, never)).toEqual([]);
  });

  it('end when the login is refused', async () => {
    const { source, session } = openedBy('operator', { [LOG_LINES]: hang });
    const ended = expect(source.queryLogs(ALL, never)).rejects.toThrow(LoginRefused);
    await pass(SECOND);
    session.refuse();
    await ended;
    await expect(source.queryLogs(ALL, never)).rejects.toThrow(LoginRefused);
  });

  it("end as any other read when a viewer's login is refused", async () => {
    const { source, session } = openedBy('viewer');
    session.refuse();
    await expect(source.queryLogs(ALL, never)).rejects.toThrow(LoginRefused);
    await expect(source.queryLogUnits(never)).rejects.toThrow(LoginRefused);
  });

  /** Counts the requests out at once to these, none of which answers. */
  function silent(site: ReturnType<typeof liveSite>, paths: string[]) {
    let out = 0;
    let most = 0;
    for (const path of paths) {
      site.answers[path] = async (query, signal) => {
        most = Math.max(most, ++out);
        try {
          return await hang(query, signal);
        } finally {
          out -= 1;
        }
      };
    }
    return () => most;
  }
  const CHART = { metric: 'cpu', host: 'c017', start: 0, end: MINUTE, stepMs: 5_000 } as const;
  const OF_PROMETHEUS = [PENDING, QUERY, RANGE, RULES];
  /** Everything that several pages could ask of Prometheus. */
  function askPrometheus({ source }: ReturnType<typeof liveSite>) {
    source.rules.subscribe(() => {});
    for (let i = 0; i < 6; i++) source.queryRange({ ...CHART, start: i }).catch(() => {});
  }

  it.each<[number, OptionalTool[]]>([
    [3, []],
    [2, ['loki']],
    [2, ['slurmrestd']],
    [2, ['loki', 'slurmrestd']],
  ])('leave Prometheus %i requests at once on a site with %j', async (limit, tools) => {
    const site = siteWith(...tools);
    const most = silent(site, OF_PROMETHEUS);
    openedBy('operator', {}, site);
    askPrometheus(site);
    await pass(3 * MINUTE);
    expect(most()).toBe(limit);
  });

  it('that hang, with Prometheus and the packs, leave a connection to the alerts', async () => {
    const site = siteWith('loki');
    // A browser keeps six connections to a site.
    const most = silent(site, [
      ...OF_PROMETHEUS,
      LOG_LINES,
      LOG_UNITS,
      HOSTS,
      ...Object.values(SUMMARIES),
    ]);
    const { source, requests } = openedBy('operator', {}, site);
    askPrometheus(site);
    for (const unit of ['', 'sshd', 'kernel']) {
      source.queryLogs({ ...ALL, unit }, never).catch(() => {});
    }
    source.queryLogUnits(never).catch(() => {});
    await pass(MINUTE);
    expect(most()).toBe(5);
    expect(requests.at(-1)!.out).toContain(LOG_LINES);
    const alertsAt = requests.filter(({ path }) => path === ALERTS).map(({ at }) => at - START);
    expect(alertsAt).toEqual([0, 10, 20, 30, 40, 50, 60].map((s) => s * SECOND));
  });
});

describe("the packs' actions", () => {
  const never = new AbortController().signal;
  const LOKI: ReadonlySet<OptionalTool> = new Set(['loki']);
  function openedBy(role: Role, first: Record<string, Answer> = {}, tools = LOKI) {
    const site = liveSite(LIVE_DEFAULTS, browserClock, undefined, tools);
    site.become({ user: 'jdoe', role });
    return opened(first, site);
  }
  const powerOn = { pack: 'operation', action: 'power.on', hosts: 'c017' };
  const drain = { pack: 'slurm', action: 'drain', hosts: 'c[017-018]' };
  const DRAINED = 'drain: done';
  type Source = ReturnType<typeof openedBy>['source'];
  const eventsOf = (source: Source, host: string) => {
    const read = source.hostDetail(host);
    if (read?.status !== 'ready') return null;
    return hostEvents(source.getSnapshot().events, read).map((e) => e.text);
  };

  it('are in the feed, by who did them, and asked for every 30 s', async () => {
    const { snapshot, asked } = openedBy('operator', {
      [AUDIT_LINES]: () => json(auditAnswer({ ...powerOn, at: START - MINUTE })),
    });
    await pass(SECOND);
    expect(snapshot().events).toMatchObject([
      { src: 'operation', host: 'c017', user: 'jdoe', text: 'power.on: done' },
    ]);
    expect(snapshot().sources.loki).toMatchObject({
      failure: null,
      refresh: 30,
    });
    await pass(MINUTE);
    expect(times(asked, AUDIT_LINES)).toBe(3);
  });

  it('are on the page of each host they were on, after 400 newer ones', async () => {
    const newer = Array.from({ length: 500 }, (_, i) => ({ ...powerOn, at: START - 500 + i }));
    const { source, snapshot } = openedBy('operator', {
      [AUDIT_LINES]: () => json(auditAnswer({ ...drain, at: START - HOUR }, ...newer)),
    });
    await pass(SECOND);
    expect(snapshot().events).toHaveLength(501);
    expect(eventsOf(source, 'c017')).toHaveLength(501);
    expect(eventsOf(source, 'c017')!.at(-1)).toBe(DRAINED);
    expect(eventsOf(source, 'c018')).toEqual([DRAINED]);
    expect(eventsOf(source, 'c212')).toEqual([]);
  });

  it('are on no page of a host the site does not have, and once on the others', async () => {
    const wild = { ...drain, at: START - MINUTE, hosts: 'c[017-018],c017,x[1-5000]' };
    const { source, snapshot } = openedBy('operator', {
      [AUDIT_LINES]: () => json(auditAnswer(wild, { ...wild, hosts: 'c[1-999999]' })),
    });
    await pass(SECOND);
    expect(snapshot().events).toHaveLength(2);
    expect(snapshot().events.map((e) => e.audit!.hosts)).toEqual([['c017', 'c018'], []]);
    expect(eventsOf(source, 'c017')).toEqual([DRAINED]);
    expect(source.hostDetail('x1')).toBeNull();
  });

  it('are not asked for while the tab is hidden', async () => {
    const { asked, hide } = openedBy('operator');
    await pass(SECOND);
    hide(true);
    await pass(10 * MINUTE);
    expect(times(asked, AUDIT_LINES)).toBe(1);
    hide(false);
    await pass(0);
    expect(times(asked, AUDIT_LINES)).toBe(2);
  });

  it('that do not come twice in a row have the banner name Loki', async () => {
    const { snapshot } = openedBy('operator', { [AUDIT_LINES]: down });
    await pass(SECOND);
    expect(outagesOf(snapshot())).toEqual([]);
    await pass(MINUTE);
    expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['Loki']);
  });

  it('are not asked for by a viewer, who has no banner for it', async () => {
    const { snapshot, asked } = openedBy('viewer', { [AUDIT_LINES]: down });
    await pass(10 * MINUTE);
    expect(asked).not.toContain(AUDIT_LINES);
    expect(outagesOf(snapshot())).toEqual([]);
  });

  it("go with a login that becomes a viewer's, and are asked for again by the next one", async () => {
    const { source, snapshot, asked, become } = openedBy('operator', {
      [AUDIT_LINES]: () => json(auditAnswer({ ...drain, at: Date.now() - MINUTE })),
    });
    await pass(5 * SECOND);
    expect(eventsOf(source, 'c018')).toEqual([DRAINED]);
    become({ user: 'jdoe', role: 'viewer' });
    expect(snapshot().events).toEqual([]);
    expect(snapshot().reads.audit).toEqual({ asOf: null, failure: null });
    expect(eventsOf(source, 'c018')).toEqual([]);
    await pass(MINUTE);
    expect(times(asked, AUDIT_LINES)).toBe(1);
    become({ user: 'jdoe', role: 'operator' });
    await pass(SECOND);
    expect(eventsOf(source, 'c018')).toEqual([DRAINED]);
  });

  it("do not come from an answer in flight when the login becomes a viewer's", async () => {
    let come = () => {};
    const { source, snapshot, asked, become } = openedBy('operator', {
      [AUDIT_LINES]: () =>
        new Promise((resolve) => {
          come = () => resolve(json(auditAnswer({ ...drain, at: START - MINUTE })));
        }),
    });
    await pass(5 * SECOND);
    become({ user: 'jdoe', role: 'viewer' });
    come();
    await pass(MINUTE);
    expect(times(asked, AUDIT_LINES)).toBe(1);
    expect(snapshot().events).toEqual([]);
    expect(snapshot().reads.audit).toEqual({ asOf: null, failure: null });
    expect(eventsOf(source, 'c018')).toEqual([]);
  });

  it.each<OptionalTool[][]>([[[]], [['slurmrestd']]])(
    'are never asked for on a site with %j alone, nor is anything else of Loki',
    async (tools) => {
      const { source, urls, snapshot } = openedBy('operator', {}, new Set(tools));
      const heard = vi.fn();
      const log = {
        host: '',
        group: '',
        rack: '',
        unit: '',
        levels: [],
        contains: '',
        windowMs: MINUTE,
        limit: 1000,
      };
      const NOT_THERE = 'Loki is not configured on this site.';
      source.tailLogs(log, { onLines: heard, onError: heard });
      await expect(source.queryLogs(log, never)).rejects.toThrow(NOT_THERE);
      await expect(source.queryLogUnits(never)).rejects.toThrow(NOT_THERE);
      await pass(10 * MINUTE);
      expect(urls().filter((url) => url.includes('relay/loki/'))).toEqual([]);
      expect(heard).not.toHaveBeenCalled();
      expect(outagesOf(snapshot())).toEqual([]);
    }
  );
});

describe('the jobs of Slurm', () => {
  const never = new AbortController().signal;
  const LOGS = {
    host: '',
    group: '',
    rack: '',
    unit: '',
    levels: [],
    contains: '',
    windowMs: 30 * MINUTE,
    limit: 1000,
  };
  function openedBy(
    role: Role,
    first: Record<string, Answer> = {},
    tools: OptionalTool[] = ['slurmrestd']
  ) {
    const site = liveSite(LIVE_DEFAULTS, browserClock, undefined, new Set(tools));
    site.become({ user: 'jdoe', role });
    return opened(first, site);
  }
  const idsOf = ({ jobs }: Snapshot) => [...jobs.running, ...jobs.pending].map(({ id }) => id);
  const IDS = [48107, 48121, 48055];
  const NEVER_READ = { asOf: null, failure: null };

  it('are read for an operator, every 30 s', async () => {
    const { snapshot, asked } = openedBy('operator');
    expect(snapshot().reads.jobs).toEqual(NEVER_READ);
    await pass(SECOND);
    expect(idsOf(snapshot())).toEqual(IDS);
    expect(snapshot().jobs.running).toHaveLength(1);
    expect(snapshot().reads.jobs).toEqual({ asOf: START, failure: null });
    await pass(MINUTE);
    expect(times(asked, BATCH_JOBS)).toBe(3);
  });

  it.each<OptionalTool[][]>([[[]], [['loki']]])(
    'are never asked for on a site with %j alone, which has no banner for them',
    async (tools) => {
      const { snapshot, asked } = openedBy('operator', { [BATCH_JOBS]: down }, tools);
      await pass(10 * MINUTE);
      expect(asked).not.toContain(BATCH_JOBS);
      expect(snapshot().reads.jobs).toEqual(NEVER_READ);
      expect(outagesOf(snapshot())).toEqual([]);
    }
  );

  it('are not asked for by a viewer, who has no banner for them', async () => {
    const { snapshot, asked } = openedBy('viewer', { [BATCH_JOBS]: down });
    await pass(10 * MINUTE);
    expect(asked).not.toContain(BATCH_JOBS);
    expect(outagesOf(snapshot())).toEqual([]);
  });

  it('are not asked for while the tab is hidden, nor once nobody listens', async () => {
    const { asked, hide, leave } = openedBy('operator');
    await pass(SECOND);
    hide(true);
    await pass(10 * MINUTE);
    expect(times(asked, BATCH_JOBS)).toBe(1);
    hide(false);
    await pass(0);
    expect(times(asked, BATCH_JOBS)).toBe(2);
    leave();
    await pass(10 * MINUTE);
    expect(times(asked, BATCH_JOBS)).toBe(2);
  });

  it("go with a login that becomes a viewer's, and are asked for again by the next one", async () => {
    const { snapshot, asked, become } = openedBy('operator');
    await pass(5 * SECOND);
    expect(idsOf(snapshot())).toEqual(IDS);
    become({ user: 'jdoe', role: 'viewer' });
    expect(idsOf(snapshot())).toEqual([]);
    expect(snapshot().reads.jobs).toEqual(NEVER_READ);
    await pass(MINUTE);
    expect(times(asked, BATCH_JOBS)).toBe(1);
    become({ user: 'jdoe', role: 'operator' });
    await pass(SECOND);
    expect(idsOf(snapshot())).toEqual(IDS);
  });

  it("do not come from an answer in flight when the login becomes a viewer's", async () => {
    let come = () => {};
    const { answers, asked, snapshot, become } = openedBy('operator');
    const given = answers[BATCH_JOBS]!;
    answers[BATCH_JOBS] = (query, signal) =>
      new Promise((resolve) => (come = () => resolve(given(query, signal))));
    await pass(5 * SECOND);
    expect(times(asked, BATCH_JOBS)).toBe(1);
    expect(snapshot().reads.jobs).toEqual(NEVER_READ);
    become({ user: 'jdoe', role: 'viewer' });
    come();
    await pass(MINUTE);
    expect(idsOf(snapshot())).toEqual([]);
    expect(snapshot().reads.jobs).toEqual(NEVER_READ);
  });

  it('are never sent for a role that goes while they wait, and are asked for by the next', async () => {
    const { source, answers, asked, snapshot, become } = openedBy('operator', {}, [
      'loki',
      'slurmrestd',
    ]);
    await pass(29 * SECOND);
    answers[LOG_LINES] = hang;
    const ended = expect(source.queryLogs(LOGS, never)).rejects.toThrow('cannot read Loki');
    // They are due after 30 s, behind that question.
    await pass(3 * SECOND);
    expect(times(asked, LOG_LINES)).toBe(1);
    expect(times(asked, BATCH_JOBS)).toBe(1);
    become({ user: 'jdoe', role: 'viewer' });
    await ended;
    await pass(5 * MINUTE);
    expect(times(asked, BATCH_JOBS)).toBe(1);
    become({ user: 'alice', role: 'operator' });
    await pass(SECOND);
    expect(times(asked, BATCH_JOBS)).toBe(2);
    expect(idsOf(snapshot())).toEqual(IDS);
  });

  it("leave the banner at once with a login that becomes a viewer's", async () => {
    const { snapshot, become } = openedBy('operator', { [BATCH_JOBS]: down });
    await pass(35 * SECOND);
    expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['slurmrestd']);
    become({ user: 'jdoe', role: 'viewer' });
    expect(outagesOf(snapshot())).toEqual([]);
  });

  it('that do not come twice in a row have the banner name slurmrestd, and the last ones stay', async () => {
    const { answers, snapshot } = openedBy('operator');
    await pass(SECOND);
    answers[BATCH_JOBS] = down;
    await pass(30 * SECOND);
    expect(outagesOf(snapshot())).toEqual([]);
    await pass(30 * SECOND);
    expect(outagesOf(snapshot())).toMatchObject([{ name: 'slurmrestd', answered: true }]);
    expect(idsOf(snapshot())).toEqual(IDS);
    expect(snapshot().reads.jobs).toMatchObject({ asOf: START, failure: { kind: 'down' } });
  });

  it("that BBUI's server cannot read have the banner say so, not that slurmrestd is silent", async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bbui-jobs-'));
    try {
      const tokenFile = join(dir, 'token');
      writeFileSync(tokenFile, 'a.b.c');
      const logs: string[] = [];
      // Slurm writes the states as a list.
      const upgraded = { jobs: [{ job_id: 1, job_state: 'RUNNING' }] };
      const read = createSlurmJobs({
        settings: { url: 'http://slurm', version: 'v0.0.46', user: 'bbui-reader', tokenFile },
        fetch: async () => json(upgraded),
        now: () => 0,
        timeoutMs: MINUTE,
        tokenTimeoutMs: MINUTE,
        stop: never,
        log: (line) => void logs.push(line),
      });
      const relayed = await read();
      expect(logs).toEqual(['slurmrestd gave an answer BBUI cannot read: job_state of a job']);

      const { answers, snapshot } = openedBy('operator');
      await pass(SECOND);
      answers[BATCH_JOBS] = () => json(JSON.parse(String(relayed.body)), relayed.status);
      await pass(MINUTE);
      const { reads } = snapshot();
      expect(reads.jobs.failure?.message).toBe('slurmrestd gave an answer BBUI cannot read');
      expect(troublesOf(snapshot(), { canRead: true, hasLoki: true })?.lines).toEqual([
        {
          key: 'jobs down',
          what: 'slurmrestd has given no answer BBUI can read',
          age: ' for 1 minute.',
          rest: 'The lists of jobs may have changed since.',
        },
      ]);
      expect(idsOf(snapshot())).toEqual(IDS);
    } finally {
      rmSync(dir, { recursive: true });
    }
  });

  it.each([
    ['no list', { jobs: null }],
    ['a list alone', []],
    ['a list of something else', { jobs: [{ id: 1 }] }],
  ])('cannot be read in an answer that is %s, which is not an empty list', async (_, body) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { snapshot } = openedBy('operator', { [BATCH_JOBS]: () => json(body) });
    await pass(SECOND);
    expect(snapshot().reads.jobs).toMatchObject({
      asOf: null,
      failure: {
        kind: 'unreadable',
        message: 'slurmrestd answered something BBUI cannot read.',
      },
    });
  });

  it('go before the log queries that wait, one question out at once for both tools', async () => {
    const { source, answers, requests } = openedBy('operator', {}, ['loki', 'slurmrestd']);
    await pass(29 * SECOND);
    const lines = answers[LOG_LINES]!;
    // Each takes 3 s: the next jobs are due while the first one is out.
    answers[LOG_LINES] = async (query, signal) => {
      await new Promise((resolve) => setTimeout(resolve, 3 * SECOND));
      return lines(query, signal);
    };
    const all = Promise.all(
      ['a', 'b', 'c'].map((contains) => source.queryLogs({ ...LOGS, contains }, never))
    );
    const before = requests.length;
    await pass(10 * SECOND);
    await all;
    const shared = [LOG_LINES, AUDIT_LINES, BATCH_JOBS];
    const since = requests.slice(before - 1).filter(({ path }) => shared.includes(path));
    expect(since.map(({ path }) => path)).toEqual([
      LOG_LINES,
      BATCH_JOBS,
      AUDIT_LINES,
      LOG_LINES,
      LOG_LINES,
    ]);
    for (const { out } of requests) {
      expect(out.filter((path) => shared.includes(path)).length).toBeLessThanOrEqual(1);
    }
  });

  it('come while Loki is down, and the lines while slurmrestd is', async () => {
    const { source, answers, snapshot } = openedBy('operator', { [LOG_LINES]: down }, [
      'loki',
      'slurmrestd',
    ]);
    const failed = expect(source.queryLogs(LOGS, never)).rejects.toThrow('does not answer');
    await pass(SECOND);
    await failed;
    expect(idsOf(snapshot())).toEqual(IDS);
    answers[LOG_LINES] = () =>
      json({ status: 'success', data: { resultType: 'streams', result: [] } });
    // It fails after the query began to wait behind it.
    answers[BATCH_JOBS] = async (query, signal) => {
      await new Promise((resolve) => setTimeout(resolve, 5 * SECOND));
      return down(query, signal);
    };
    await pass(30 * SECOND);
    const asking = source.queryLogs(LOGS, never);
    await pass(5 * SECOND);
    expect(await asking).toEqual([]);
    expect(snapshot().reads.jobs.failure).toMatchObject({ kind: 'down', count: 1 });
  });

  it('leave a connection to the alerts when everything hangs', async () => {
    const HUNG = [PENDING, QUERY, HOSTS, ...Object.values(SUMMARIES)];
    const SHARED = [LOG_LINES, AUDIT_LINES, LOG_UNITS, BATCH_JOBS];
    const first = Object.fromEntries([...HUNG, ...SHARED].map((path) => [path, hang]));
    const { source, requests } = openedBy('operator', first, ['loki', 'slurmrestd']);
    source.queryLogs(LOGS, never).catch(() => {});
    source.queryLogUnits(never).catch(() => {});
    await pass(3 * MINUTE);
    const mostOf = (paths: string[]) =>
      Math.max(...requests.map(({ out }) => out.filter((path) => paths.includes(path)).length));
    expect(mostOf([...HUNG, ...SHARED])).toBe(5);
    expect(mostOf(SHARED)).toBe(1);
    expect(requests.map(({ path }) => path)).toContain(BATCH_JOBS);
  });
});

describe('the probe groups', () => {
  it.each<[string, Answer, string]>([
    ['groups', () => json({ groups: [] }), 'answered'],
    ['404', absent, 'Supervision answered HTTP 404.'],
  ])(
    'are asked again for another operator, not given the %s of the first',
    async (_, answer, said) => {
      const site = opened({ [PROBE_GROUPS]: answer });
      const { source, asked, become } = site;
      const ask = () =>
        source.queryProbeGroups().then(
          () => 'answered',
          (error: unknown) => (error as Error).message
        );
      become({ user: 'jdoe', role: 'operator' });
      await pass(SECOND);
      expect([await ask(), await ask()]).toEqual([said, said]);
      expect(times(asked, PROBE_GROUPS)).toBe(1);
      become({ user: 'jdoe', role: 'viewer' });
      become({ user: 'alice', role: 'operator' });
      expect(await ask()).toBe(said);
      expect(times(asked, PROBE_GROUPS)).toBe(2);
    }
  );
});

describe('Loki and slurmrestd, on their one connection', () => {
  const never = new AbortController().signal;
  const LOGS = {
    host: '',
    group: '',
    rack: '',
    unit: '',
    levels: [],
    contains: '',
    windowMs: 30 * MINUTE,
    limit: 1000,
  };
  const OF_LOKI = [LOG_LINES, AUDIT_LINES, LOG_UNITS];
  /** What the relay says of a tool that hangs, after the time it takes on a real network. */
  const late: Answer = async (query, signal) => {
    await new Promise((resolve) => setTimeout(resolve, 30 * SECOND + 50));
    return down(query, signal);
  };
  function openedWith(
    slow: Answer,
    paths: string[],
    tools: OptionalTool[] = ['loki', 'slurmrestd']
  ) {
    const site = liveSite(LIVE_DEFAULTS, browserClock, undefined, new Set(tools));
    site.become({ user: 'jdoe', role: 'operator' });
    return opened(Object.fromEntries(paths.map((path) => [path, slow])), site);
  }
  type Source = ReturnType<typeof openedWith>['source'];
  /** Asks again 30 s after each answer or failure, as the Logs page, and notes how long it took. */
  function askAgain(ask: () => Promise<unknown>) {
    const waits: number[] = [];
    const said = new Set<string>();
    const run = async () => {
      for (;;) {
        const at = Date.now();
        said.add(
          await ask().then(
            () => 'answered',
            (error: unknown) => (error as Error).message
          )
        );
        waits.push(Date.now() - at);
        await new Promise((resolve) => setTimeout(resolve, 30 * SECOND));
      }
    };
    void run();
    return { waits, said };
  }
  const pages = (source: Source) => {
    const told: (string | null)[] = [];
    const toldAt: number[] = [];
    const onError = (message: string | null) => {
      told.push(message);
      toldAt.push(Date.now() - START);
    };
    const heard = vi.fn();
    source.tailLogs(LOGS, { onLines: heard, onError });
    return {
      lines: askAgain(() => source.queryLogs(LOGS, never)),
      units: askAgain(() => source.queryLogUnits(never)),
      told,
      toldAt,
      heard,
    };
  };

  describe.each([
    ['give nothing', hang, 'BBUI took more than 35 seconds.'],
    ['get a 504 from the relay', late, 'The tool does not answer'],
  ])('when both %s', (_, slow, why) => {
    it('has every log question told, and the page that follows, though three wait', async () => {
      const { source } = openedWith(slow, [...OF_LOKI, BATCH_JOBS]);
      const { lines, units, told, toldAt } = pages(source);
      await pass(HOUR);
      for (const { waits, said } of [lines, units]) {
        expect(waits.length).toBeGreaterThan(10);
        expect(Math.max(...waits)).toBeLessThanOrEqual(285 * SECOND);
        expect([...said]).toEqual([why]);
      }
      // At the second failure in a row, as for a Loki that hangs alone.
      expect(told).toEqual([why]);
      expect(toldAt[0]).toBeLessThanOrEqual(665 * SECOND);
    });

    it('has one log question told within 140 s, and a page that follows alone within 280 s', async () => {
      const one = openedWith(slow, [...OF_LOKI, BATCH_JOBS]);
      const { waits } = askAgain(() => one.source.queryLogs(LOGS, never));
      const followed = openedWith(slow, [...OF_LOKI, BATCH_JOBS]);
      const toldAt: number[] = [];
      followed.source.tailLogs(LOGS, {
        onLines: () => {},
        onError: () => toldAt.push(Date.now() - START),
      });
      await pass(20 * MINUTE);
      expect(waits.length).toBeGreaterThan(5);
      expect(Math.max(...waits)).toBeLessThanOrEqual(140 * SECOND);
      expect(toldAt).toHaveLength(1);
      expect(toldAt[0]).toBeLessThanOrEqual(280 * SECOND);
    });

    it('asks Loki again by itself, and has the lines once it is back', async () => {
      const { source, answers, snapshot, asked } = openedWith(slow, [...OF_LOKI, BATCH_JOBS]);
      const given = liveSite().answers;
      const { told, heard } = pages(source);
      await pass(20 * MINUTE);
      expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['Loki', 'slurmrestd']);
      for (const path of OF_LOKI) answers[path] = given[path]!;
      asked.length = 0;
      await pass(3 * MINUTE);
      expect(told).toEqual([why, null]);
      expect(heard).toHaveBeenCalled();
      expect(times(asked, AUDIT_LINES)).toBeGreaterThan(0);
      expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['slurmrestd']);
      expect(await source.queryLogUnits(never)).toEqual(['kernel', 'sshd']);
    });
  });

  it.each<[string, OptionalTool[]]>([
    ['Loki alone', ['loki']],
    ['both tools', ['loki', 'slurmrestd']],
  ])(
    "gives the lines and the units though the packs' actions are too slow, with %s",
    async (_, tools) => {
      const { source, snapshot } = openedWith(hang, [AUDIT_LINES], tools);
      const { lines, units, told } = pages(source);
      await pass(10 * MINUTE);
      for (const { waits, said } of [lines, units]) {
        expect([...said]).toEqual(['answered']);
        expect(waits.length).toBeGreaterThan(5);
        expect(Math.max(...waits)).toBeLessThanOrEqual(35 * SECOND);
      }
      expect(told).toEqual([]);
      expect(snapshot().reads.audit.failure?.message).toBe('BBUI took more than 35 seconds.');
    }
  );

  it('gives the units that wait behind a log query that is too slow', async () => {
    const { source } = openedWith(hang, [LOG_LINES], ['loki']);
    const heavy = expect(source.queryLogs(LOGS, never)).rejects.toThrow('more than 35 seconds');
    const units = source.queryLogUnits(never);
    await pass(36 * SECOND);
    await heavy;
    expect(await units).toEqual(['kernel', 'sshd']);
  });

  it('has the jobs read on while Loki alone hangs, and nothing of slurmrestd fails', async () => {
    const { source, asked, snapshots, snapshot } = openedWith(hang, OF_LOKI);
    pages(source);
    await pass(10 * MINUTE);
    // Every 30 s, and the time that a question of Loki holds the connection.
    expect(times(asked, BATCH_JOBS)).toBeGreaterThanOrEqual(8);
    expect(snapshots.filter(({ reads }) => reads.jobs.failure !== null)).toEqual([]);
    expect(snapshot().reads.jobs.asOf).toBeGreaterThan(Date.now() - 2 * MINUTE);
    expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['Loki']);
  });

  it('has the log questions answered between the reads of a slurmrestd that hangs', async () => {
    const { source, snapshot, snapshots } = openedWith(hang, [BATCH_JOBS]);
    const { lines, units, told, heard } = pages(source);
    await pass(10 * MINUTE);
    for (const { waits, said } of [lines, units]) {
      expect([...said]).toEqual(['answered']);
      expect(Math.max(...waits)).toBeLessThanOrEqual(35 * SECOND);
    }
    expect(told).toEqual([]);
    expect(heard).toHaveBeenCalled();
    expect(snapshots.filter(({ reads }) => reads.audit.failure !== null)).toEqual([]);
    expect(outagesOf(snapshot()).map(({ name }) => name)).toEqual(['slurmrestd']);
  });

  it.each<[string, (site: ReturnType<typeof openedWith>) => void, string | typeof LoginRefused]>([
    [
      "becomes a viewer's",
      ({ become }) => become({ user: 'jdoe', role: 'viewer' }),
      'Your account cannot read Loki.',
    ],
    ['is refused', ({ session }) => session.refuse(), LoginRefused],
  ])('ends what waits for a login that %s, for that reason', async (_, lose, why) => {
    const site = openedWith(hang, [...OF_LOKI, BATCH_JOBS]);
    const { source, requests } = site;
    const heard = vi.fn();
    source.tailLogs(LOGS, { onLines: heard, onError: heard });
    const ended = [source.queryLogs(LOGS, never), source.queryLogUnits(never)].map((asking) =>
      expect(asking).rejects.toThrow(why)
    );
    await pass(10 * SECOND);
    const shared = [...OF_LOKI, BATCH_JOBS];
    // The jobs are out: every question of Loki waits.
    expect(requests.filter(({ path }) => shared.includes(path)).map(({ path }) => path)).toEqual([
      BATCH_JOBS,
    ]);
    lose(site);
    await Promise.all(ended);
    await pass(5 * MINUTE);
    expect(requests.filter(({ path }) => shared.includes(path))).toHaveLength(1);
    expect(heard).not.toHaveBeenCalled();
  });
});

describe('what the source cannot do yet', () => {
  it('gives what the lists say of a host once they answer, and null for one they do not have', async () => {
    const { source, leave } = opened();
    expect(source.hostDetail('c017')).toEqual({ status: 'loading' });
    expect(source.hostDetail('zz9')).toEqual({ status: 'loading' });
    await vi.advanceTimersByTimeAsync(1_000);
    const unread = { asOf: null, failure: null };
    expect(source.hostDetail('c017')).toEqual({
      status: 'ready',
      host: source.getSnapshot().hosts.find((h) => h.name === 'c017'),
      inventory: source.getSnapshot().inventory.find((h) => h.name === 'c017'),
      supervision: null,
      events: [],
      // Nothing asks for what the store keeps of a host that no page watches: its read says so.
      store: { notes: [], claim: null, logbook: [] },
      reads: {
        supervision: unread,
        events: unread,
        config: unread,
        inventory: unread,
        store: unread,
      },
    });
    expect(source.hostDetail('zz9')).toBeNull();
    leave();
  });

  it('gives the first of two hosts of one name, and a host of the last list only', async () => {
    const host = (name: string, group: string) => ({ host: name, group });
    let hosts = [host('c017', 'fn_first'), host('c017', 'fn_second'), host('c018', 'fn_first')];
    const { source, leave } = opened({ [HOSTS]: () => json({ hosts }) });
    await vi.advanceTimersByTimeAsync(1_000);
    const group = { group: 'fn_first' };
    expect(source.hostDetail('c017')).toMatchObject({ host: group, inventory: group });
    expect(source.hostDetail('c018')).toMatchObject({ host: group, inventory: group });
    hosts = [host('c017', 'fn_third')];
    await vi.advanceTimersByTimeAsync(HOUR);
    expect(source.hostDetail('c017')).toMatchObject({ host: { group: 'fn_third' } });
    expect(source.hostDetail('c018')).toBeNull();
    leave();
  });

  it('gives the same detail of a host until the next snapshot', async () => {
    const { source, leave } = opened();
    expect(source.hostDetail('c017')).toBe(source.hostDetail('c017'));
    await vi.advanceTimersByTimeAsync(1_000);
    const first = source.hostDetail('c017');
    expect(source.hostDetail('c017')).toBe(first);
    const snapshot = source.getSnapshot();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(source.getSnapshot()).not.toBe(snapshot);
    expect(source.hostDetail('c017')).not.toBe(first);
    leave();
  });

  it('refuses every action in the call, and rejects the link of a silence', async () => {
    const { source, asked } = liveSite();
    const { act, store } = source;
    const actions = Object.values(act) as (() => unknown)[];
    expect(actions).toHaveLength(9);
    for (const call of actions) expect(call).toThrow('BBUI only reads this site');
    await expect(store.linkSilence('s-1', ['c001'])).rejects.toThrow('BBUI only reads this site');
    expect(asked).toEqual([]);
  });
});

it("gives Prometheus' own words for a question it refuses", async () => {
  const { answers, source } = opened();
  answers[RANGE] = () => json(error422, 422);
  await expect(
    source.queryRange({ metric: 'clusterPowerW', start: 0, end: 60_000, stepMs: 5_000 })
  ).rejects.toThrow(error422.error);
});
