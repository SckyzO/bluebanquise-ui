import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../app/role';
import type { HostDetail } from '../data/model';
import { holds } from '../data/normalize/parts';
import hostConfig from './fixtures/host-config.json';
import {
  absent,
  down,
  hang,
  hostDetail,
  HOSTS,
  json,
  liveSite,
  opened,
  refuse,
  routesOf,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  supervisionList,
  type Answer,
} from './fixtures/site';
import { API } from './fixtures/store';
import { HUNG_WAIT_MS, READ_TIMEOUT_MS } from './http';
import { ABSENT_MS, ABSENT_ONCE_MS } from './packs';

const START = Date.parse('2026-12-23T10:00:00Z');
const SECOND = 1_000;
const MINUTE = 60_000;
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Site = ReturnType<typeof opened>;

function openedBy(role: Role, first: Record<string, Answer> = {}, site = liveSite()): Site {
  site.become({ user: 'jdoe', role });
  return opened(first, site);
}
/** A site whose lists have answered: what a page finds when the reader comes to it. */
async function settled(first: Record<string, Answer> = {}, role: Role = 'operator') {
  const site = openedBy(role, first);
  await pass(SECOND);
  return site;
}
/** When each of these was asked, in seconds since `from`. */
const timesOf = ({ requests }: Site, path: string, from = START) =>
  requests
    .filter((one) => one.path === path && one.at >= from)
    .map(({ at }) => (at - from) / SECOND);
const every = (seconds: number, last: number) =>
  Array.from({ length: Math.floor(last / seconds) + 1 }, (_, i) => i * seconds);
// Not BBUI's own, for what its store keeps (indexStore.test.tsx).
const isOfHost = (path: string) => /\/hosts\/./.test(path) && !path.startsWith(API);
/** The routes of a host asked so far, in order. */
const askedOfHosts = ({ asked }: Site) => asked.filter(isOfHost);
/** What the source says of a host its list has. */
function detailOf({ source }: Site, name: string): HostDetail {
  const read = source.hostDetail(name);
  if (read?.status !== 'ready') throw new Error(`${name} is not ready`);
  return read;
}
const NO_ANSWER = { asOf: null, failure: null };
const error = (status: number, message: string) => () => json({ error: message }, status);
/** An answer that takes `ms`, whatever happens to its question. */
const late =
  (ms: number, answer: Answer): Answer =>
  async (query, signal) => {
    await pause(ms);
    return answer(query, signal);
  };

/** `count` hosts in maintenance: what the lists say of them, and routes that take `ms` each. */
function inMaintenance(count: number, ms: number) {
  const names = Array.from({ length: count }, (_, i) => `n${String(i + 1).padStart(3, '0')}`);
  const states: Record<string, 'maintenance' | 'error' | 'ok'> = {};
  const stateOf = (host: string) => states[host] ?? 'maintenance';
  const [listed] = supervisionList().hosts;
  const summary = () => {
    const now = summaryNow('supervision');
    const ofHost = (host: string) => ({
      state: stateOf(host),
      text: stateOf(host),
      url: `hosts/${host}`,
      as_of: now.as_of,
    });
    return { ...now, hosts: Object.fromEntries(names.map((host) => [host, ofHost(host)])) };
  };
  const answers: Record<string, Answer> = {
    [HOSTS]: () => json({ hosts: names.map((host) => ({ host, group: 'fn_compute' })) }),
    [SUMMARIES.supervision]: () => json(summary()),
    [SUPERVISION_HOSTS]: () =>
      json({
        hosts: names.map((host) => ({
          ...listed!,
          host,
          state: stateOf(host),
          latched: false,
          failed: [],
        })),
      }),
  };
  for (const host of names) {
    answers[routesOf(host).detail] = late(ms, () => json(hostDetail(host, 'jdoe')));
    answers[routesOf(host).events] = late(ms, () => json({ events: [] }));
  }
  return { names, states, answers };
}

describe('a host that a page shows', () => {
  const { detail, events, config, federator } = routesOf('c017');

  it('is read at once, then each route at its period', async () => {
    const site = openedBy('operator');
    site.source.watchHosts(['c017'], 'page');
    await pass(11 * MINUTE);
    expect(timesOf(site, detail)).toEqual(every(30, 660));
    expect(timesOf(site, events)).toEqual(every(30, 660));
    expect(timesOf(site, config)).toEqual([0, 600]);
    expect(timesOf(site, federator)).toEqual([0, 600]);
    expect(site.asked).not.toContain(routesOf('c017').console);
  });

  it('gives its checks, its events, its configuration and its addresses', async () => {
    const site = await settled();
    expect(detailOf(site, 'c017')).toMatchObject({
      supervision: null,
      events: [],
      inventory: { ip: null, ibIp: null },
      reads: { supervision: NO_ANSWER, events: NO_ANSWER, config: NO_ANSWER, inventory: NO_ANSWER },
    });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    const c017 = detailOf(site, 'c017');
    expect(c017.supervision).toMatchObject({
      lastProbe: Date.parse('2026-12-24T17:35:22+00:00'),
      config: { sshUser: { value: 'root' } },
      maintenance: null,
    });
    expect(c017.supervision!.probes.filter(({ ok }) => ok === false)).toMatchObject([
      { id: 'ssh_check_dmesg_errors', args: 'crit' },
    ]);
    expect(c017.events.map(({ id, host }) => [id, host])).toEqual([
      ['supervision/c017/4', 'c017'],
      ['supervision/c017/2', 'c017'],
    ]);
    expect(c017.inventory).toMatchObject({
      rack: 'r01',
      ip: '10.10.0.17',
      ibIp: '10.20.0.17',
      bmcIp: null,
    });
    const read = { asOf: START + SECOND, failure: null };
    expect(c017.reads).toEqual({
      supervision: read,
      events: read,
      config: read,
      inventory: read,
      store: { asOf: START + SECOND, failure: null },
    });
  });

  it('comes out with a snapshot, one part after the other', async () => {
    const site = await settled({ [events]: hang });
    site.source.watchHosts(['c017'], 'page');
    const before = site.snapshot();
    await pass(1_100);
    expect(site.snapshot()).not.toBe(before);
    expect(detailOf(site, 'c017').supervision).not.toBeNull();
    expect(detailOf(site, 'c017').reads.events).toEqual(NO_ANSWER);
  });

  it('is the same object until a snapshot or a part of its own', async () => {
    const site = await settled({ [events]: late(300, () => json({ events: [] })) });
    site.source.watchHosts(['c017'], 'page');
    await pass(100);
    const { snapshot } = site;
    const [at, first] = [snapshot(), site.source.hostDetail('c017')];
    expect(site.source.hostDetail('c017')).toBe(first);
    await pass(250);
    expect(snapshot()).toBe(at);
    const second = site.source.hostDetail('c017');
    expect(second).not.toBe(first);
    expect(site.source.hostDetail('c017')).toBe(second);
  });

  it('waits for the summary of the pack, and asks nothing of one that is not installed', async () => {
    const site = openedBy('operator', { [SUMMARIES.supervision]: absent });
    site.source.watchHosts(['c017'], 'page');
    await pass(2 * MINUTE);
    expect(askedOfHosts(site)).toEqual([federator]);
    delete site.answers[SUMMARIES.supervision];
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(30 * SECOND);
    expect(site.asked).toContain(detail);
  });

  it('loses what the pack said when the pack goes, and keeps the addresses', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.answers[SUMMARIES.supervision] = absent;
    await pass(70 * SECOND);
    const c017 = detailOf(site, 'c017');
    expect(c017).toMatchObject({ supervision: null, events: [] });
    expect(c017.reads).toMatchObject({
      supervision: NO_ANSWER,
      events: NO_ANSWER,
      config: NO_ANSWER,
      inventory: { failure: null },
    });
    expect(c017.inventory.ip).toBe('10.10.0.17');
    const from = Date.now();
    await pass(5 * MINUTE);
    expect(timesOf(site, detail, from)).toEqual([]);
  });

  it('is not asked for once its pack has gone, though it was next in line', async () => {
    const site = openedBy('operator');
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.answers[SUMMARIES.supervision] = late(200, absent);
    await pass(2 * MINUTE);
    // The detail waits behind the summary, whose second 404 says that the pack has gone.
    expect(timesOf(site, SUMMARIES.supervision).slice(0, 3)).toEqual([0, 30, 60.2]);
    expect(timesOf(site, detail)).toEqual([0, 30.2]);
  });

  it('is not asked for a name the inventory does not have', async () => {
    const site = await settled();
    site.source.watchHosts(['zz9'], 'page');
    await pass(MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
    expect(site.source.hostDetail('zz9')).toBeNull();
  });

  it('puts its name in the address as it must be written', async () => {
    const name = 'a b/c';
    const site = openedBy('operator', {
      [HOSTS]: () => json({ hosts: [{ host: name, group: 'fn_compute' }] }),
    });
    site.source.watchHosts([name], 'page');
    await pass(SECOND);
    expect(site.asked).toContain(`${SUPERVISION_HOSTS}/a%20b%2Fc/events`);
  });
});

describe('the hosts whose services the window of the Overview lists', () => {
  it('have their checks read every 30 seconds, until it closes', async () => {
    const site = openedBy('operator');
    const close = site.source.watchHosts(['c017'], 'services');
    await pass(65 * SECOND);
    const { detail, events } = routesOf('c017');
    expect(timesOf(site, detail)).toEqual([0, 30, 60]);
    // Now, which may watch the same host, keeps its events.
    expect(new Set(askedOfHosts(site))).toEqual(new Set([detail, events]));
    expect(detailOf(site, 'c017').supervision?.probes.length).toBeGreaterThan(0);
    close();
    const asked = askedOfHosts(site).length;
    await pass(5 * MINUTE);
    expect(askedOfHosts(site)).toHaveLength(asked);
  });

  it('are read for the window too when Now watches them in error', async () => {
    const site = openedBy('operator');
    site.source.watchHosts(['c017'], 'error');
    await pass(SECOND);
    site.source.watchHosts(['c017'], 'services');
    await pass(SECOND);
    const { detail, events } = routesOf('c017');
    expect(askedOfHosts(site)).toEqual([events, detail]);
  });

  it('are not read for a viewer', async () => {
    const site = openedBy('viewer');
    site.source.watchHosts(['c017'], 'services');
    await pass(MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
  });
});

describe('the hosts in error', () => {
  it('have their events read at once, then after 5 minutes, and nothing else', async () => {
    const site = openedBy('operator');
    site.source.watchHosts(['c017'], 'error');
    await pass(11 * MINUTE);
    const { events } = routesOf('c017');
    expect(timesOf(site, events)).toEqual([0, 300, 600]);
    expect(new Set(askedOfHosts(site))).toEqual(new Set([events]));
    expect(detailOf(site, 'c017').events.length).toBeGreaterThan(0);
  });

  it('take the places that those in maintenance leave among the 100, the first by name', async () => {
    const { names, answers } = inMaintenance(130, 0);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names.slice(0, 40).reverse(), 'error');
    site.source.watchHosts(names.slice(40, 110), 'maintenance');
    await pass(MINUTE);
    const asked = new Set(askedOfHosts(site));
    const eventsOf = (list: string[]) => list.map((name) => routesOf(name).events);
    expect(asked.size).toBe(70 * 2 + 30);
    for (const path of eventsOf([...names.slice(0, 30), ...names.slice(40, 110)])) {
      expect(asked).toContain(path);
    }
    for (const path of eventsOf(names.slice(30, 40))) expect(asked).not.toContain(path);
  });

  it('are read again when another check fails', async () => {
    let failed = ['ssh_check_services'];
    const site = openedBy('operator', {
      [SUPERVISION_HOSTS]: () => json(supervisionList({ c017: { failed } })),
    });
    site.source.watchHosts(['c017'], 'error');
    await pass(10 * SECOND);
    const { events } = routesOf('c017');
    expect(askedOfHosts(site)).toEqual([events]);
    failed = ['check_bmc', 'ssh_check_services'];
    // Before its own 5 minutes: with the list that says it, read every 2.
    await pass(3 * MINUTE);
    expect(askedOfHosts(site)).toEqual([events, events]);
  });

  it('are read again when a probe of one is not checked any more', async () => {
    let not_checked = ['check_prometheus@node_temperature'];
    const site = openedBy('operator', {
      [SUPERVISION_HOSTS]: () => json(supervisionList({ c017: { not_checked } })),
    });
    site.source.watchHosts(['c017'], 'error');
    await pass(10 * SECOND);
    const { events } = routesOf('c017');
    expect(askedOfHosts(site)).toEqual([events]);
    not_checked = [];
    await pass(3 * MINUTE);
    expect(askedOfHosts(site)).toEqual([events, events]);
  });

  it('have their turn, though those in maintenance take longer than their period', async () => {
    const { names, answers } = inMaintenance(100, 2 * SECOND);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names.slice(0, 99), 'maintenance');
    site.source.watchHosts(['n100'], 'error');
    await pass(7 * MINUTE);
    expect(timesOf(site, routesOf('n100').events)).toHaveLength(1);
  });

  it('are brought forward once in 5 minutes by a summary that fails and answers in turn', async () => {
    let asked = 0;
    const { events } = routesOf('c017');
    const site = openedBy('operator', {
      [SUMMARIES.supervision]: (...question) =>
        asked++ % 2 === 0 ? json(summaryNow('supervision')) : down(...question),
      [events]: down,
    });
    site.source.watchHosts(['c017'], 'error');
    await pass(5 * MINUTE);
    expect(timesOf(site, events)).toEqual([0, 30, 60]);
  });

  it('say who and why once in maintenance, and have their events alone read after it', async () => {
    const { states, answers } = inMaintenance(1, 0);
    states.n001 = 'error';
    const { detail, events } = routesOf('n001');
    const site = openedBy('operator', answers);
    const leaveError = site.source.watchHosts(['n001'], 'error');
    await pass(10 * SECOND);
    states.n001 = 'maintenance';
    await pass(30 * SECOND);
    leaveError();
    const leave = site.source.watchHosts(['n001'], 'maintenance');
    await pass(SECOND);
    expect(detailOf(site, 'n001').supervision?.maintenance?.by).toBe('jdoe');
    states.n001 = 'error';
    await pass(30 * SECOND);
    leave();
    site.source.watchHosts(['n001'], 'error');
    await pass(SECOND);
    const before = timesOf(site, detail).length;
    await pass(6 * MINUTE);
    expect(timesOf(site, detail)).toHaveLength(before);
    expect(timesOf(site, events).at(-1)).toBeGreaterThan(300);
  });

  it('are not read for a viewer', async () => {
    const site = openedBy('viewer');
    site.source.watchHosts(['c017'], 'error');
    await pass(MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
  });
});

describe('the hosts in maintenance', () => {
  it('are read at once, then after 5 minutes, without what never changes', async () => {
    const site = openedBy('operator');
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(11 * MINUTE);
    const { detail, events, config, federator } = routesOf('c212');
    expect(timesOf(site, detail)).toEqual([0, 300, 600]);
    expect(timesOf(site, events)).toEqual([0, 300, 600]);
    expect(site.asked).not.toContain(config);
    expect(site.asked).not.toContain(federator);
  });

  it('are the first 100 by name, one request at a time, and the summary goes on', async () => {
    const { names, answers } = inMaintenance(120, SECOND);
    const site = openedBy('operator', answers);
    site.source.watchHosts([...names].reverse(), 'maintenance');
    await pass(4 * MINUTE);
    const asked = askedOfHosts(site);
    expect(asked).toHaveLength(200);
    expect(new Set(asked).size).toBe(200);
    expect(asked[0]).toBe(routesOf('n001').detail);
    expect(asked).toContain(routesOf('n100').events);
    expect(asked).not.toContain(routesOf('n101').detail);
    for (const { out } of site.requests) {
      expect(out.filter(isOfHost).length).toBeLessThanOrEqual(1);
    }
    const times = timesOf(site, SUMMARIES.supervision);
    const gaps = times.slice(1).map((time, i) => time - times[i]!);
    expect(times.length).toBeGreaterThanOrEqual(8);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(31);
    expect(detailOf(site, 'n100').supervision?.maintenance?.by).toBe('jdoe');
    expect(detailOf(site, 'n101').supervision).toBeNull();
  });

  it('are read again alone when the lists say something else of one', async () => {
    const { names, states, answers } = inMaintenance(20, 0);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    await pass(10 * SECOND);
    expect(askedOfHosts(site)).toHaveLength(40);
    states.n007 = 'error';
    await pass(MINUTE);
    const { detail, events } = routesOf('n007');
    expect(askedOfHosts(site).slice(40)).toEqual([detail, events]);
  });

  it.each([
    ['', {}],
    [', though its list does not answer', { [SUPERVISION_HOSTS]: down }],
  ])('say nothing of a maintenance that ended while nobody watched them%s', async (_, first) => {
    const { states, answers } = inMaintenance(1, 0);
    const { detail, events } = routesOf('n001');
    const site = openedBy('operator', { ...answers, ...first });
    const unwatch = site.source.watchHosts(['n001'], 'maintenance');
    await pass(10 * SECOND);
    expect(detailOf(site, 'n001').supervision?.maintenance?.by).toBe('jdoe');
    states.n001 = 'ok';
    await pass(30 * SECOND);
    // As Now does: the host is no longer in maintenance.
    unwatch();
    await pass(MINUTE);
    const before = askedOfHosts(site).length;
    // Read once in between: what was made of the answers must go with them.
    detailOf(site, 'n001');
    states.n001 = 'maintenance';
    site.answers[detail] = late(SECOND, () => json(hostDetail('n001', 'alice')));
    await pass(30 * SECOND);
    expect(detailOf(site, 'n001').supervision).toBeNull();
    expect(askedOfHosts(site)).toHaveLength(before);
    site.source.watchHosts(['n001'], 'maintenance');
    await pass(SECOND / 2);
    expect(detailOf(site, 'n001').supervision).toBeNull();
    await pass(SECOND);
    expect(detailOf(site, 'n001').supervision?.maintenance?.by).toBe('alice');
    expect(askedOfHosts(site).slice(before)).toEqual([detail, events]);
  });

  it('keep who and why while they are read again for a check that fails', async () => {
    let failed: string[] = [];
    const { detail } = routesOf('c212');
    const site = openedBy('operator', {
      [detail]: () => json(hostDetail('c212', 'jdoe')),
      [SUPERVISION_HOSTS]: () => json(supervisionList({ c212: { failed } })),
    });
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(10 * SECOND);
    failed = ['ssh'];
    site.answers[detail] = hang;
    await pass(4 * MINUTE);
    expect(timesOf(site, detail).length).toBeGreaterThan(1);
    expect(detailOf(site, 'c212').supervision?.maintenance?.by).toBe('jdoe');
  });

  it('are not read again when a list first answers, nor for a new pass of the probes', async () => {
    let last_probe = '2026-12-23T09:48:29.000Z';
    const site = openedBy('operator', {
      [SUPERVISION_HOSTS]: late(5 * SECOND, () => json(supervisionList({ c212: { last_probe } }))),
    });
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(10 * SECOND);
    last_probe = '2026-12-23T10:00:29.000Z';
    await pass(4 * MINUTE);
    expect(askedOfHosts(site)).toHaveLength(2);
  });

  it('are asked again soon after a first silence, and after the period from then on', async () => {
    const [c018, c212] = [routesOf('c018').detail, routesOf('c212').detail];
    const site = openedBy('operator', {
      [c018]: error(404, 'c018 is not a supervised host'),
      [c212]: down,
    });
    site.source.watchHosts(['c018', 'c212'], 'maintenance');
    await pass(400 * SECOND);
    expect(timesOf(site, c018)).toEqual([0, 300]);
    expect(timesOf(site, c212)).toEqual([0, 30, 330]);
  });

  it('do not press a pack that answers none of them', async () => {
    const { names, answers } = inMaintenance(100, 0);
    for (const host of names) {
      answers[routesOf(host).detail] = down;
      answers[routesOf(host).events] = down;
    }
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    await pass(10 * MINUTE);
    // At 0, 30 and 330 s.
    expect(askedOfHosts(site)).toHaveLength(3 * 200);
  });

  it('keep their period whenever the reader leaves the tab, but for one that changed', async () => {
    const { names, states, answers } = inMaintenance(100, 0);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    for (let minute = 1; minute < 10; minute++) {
      await pass(55 * SECOND);
      site.hide(true);
      if (minute === 2) states.n007 = 'error';
      await pass(5 * SECOND);
      site.hide(false);
    }
    await pass(30 * SECOND);
    const { detail, events } = routesOf('n007');
    const others = askedOfHosts(site).filter((path) => path !== detail && path !== events);
    // At 0 and 300 s.
    expect(others).toHaveLength(2 * 2 * 99);
    expect(timesOf(site, detail).map(Math.round)).toEqual([0, 120, 420]);
  });

  it('are read on return when their period ended meanwhile', async () => {
    const site = await settled();
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(5 * SECOND);
    site.hide(true);
    await pass(10 * MINUTE);
    site.hide(false);
    await pass(SECOND);
    expect(timesOf(site, routesOf('c212').detail)).toEqual([1, 606]);
  });

  it('are asked at once for what failed when the summary answers again', async () => {
    const site = openedBy('operator');
    const { detail, events } = routesOf('c212');
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(290 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    site.answers[detail] = down;
    await pass(50 * SECOND);
    delete site.answers[detail];
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(3 * MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 300, 330, 360]);
    expect(timesOf(site, events)).toEqual([0, 300]);
    expect(detailOf(site, 'c212').reads.supervision.failure).toBeNull();
  });

  it('are asked at once too after an outage that the summary met once', async () => {
    const { detail } = routesOf('c212');
    const site = openedBy('operator');
    await pass(10 * SECOND);
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(295 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    site.answers[detail] = down;
    await pass(40 * SECOND);
    delete site.answers[detail];
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(MINUTE);
    expect(timesOf(site, detail)).toEqual([10, 310, 340, 360]);
  });

  it('are brought forward once in 5 minutes by a summary that fails and answers in turn', async () => {
    const { names, answers } = inMaintenance(100, 0);
    const answer = answers[SUMMARIES.supervision]!;
    let asked = 0;
    answers[SUMMARIES.supervision] = (...question) =>
      (asked++ % 2 === 0 ? answer : down)(...question);
    for (const host of names) {
      answers[routesOf(host).detail] = down;
      answers[routesOf(host).events] = down;
    }
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    await pass(10 * MINUTE - SECOND);
    // The first silence is asked again at 30 s, and the summary is back every minute. At 360 s the
    // period ends too.
    expect(timesOf(site, routesOf('n001').detail)).toEqual([0, 30, 60, 360, 360]);
    expect(askedOfHosts(site)).toHaveLength(5 * 200);
  });

  it('do not keep the host of a page from being asked at each recovery', async () => {
    const [c017, c212] = [routesOf('c017').detail, routesOf('c212').detail];
    let asked = 0;
    const site = openedBy('operator', {
      [SUMMARIES.supervision]: (...question) =>
        asked++ % 2 === 0 ? json(summaryNow('supervision')) : down(...question),
      [c017]: down,
      [c212]: down,
    });
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(70 * SECOND);
    site.source.watchHosts(['c017'], 'page');
    await pass(MINUTE);
    // The summary is back at 60 s, then at 120 s.
    expect(timesOf(site, c212)).toEqual([0, 30, 60]);
    expect(timesOf(site, c017)).toEqual([70, 100, 120]);
  });

  it('are asked at once after an outage, though the summary alone had failed just before', async () => {
    const site = openedBy('operator');
    const { detail } = routesOf('c212');
    const up = () => json(summaryNow('supervision'));
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(200 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    await pass(20 * SECOND);
    site.answers[SUMMARIES.supervision] = up;
    await pass(70 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    site.answers[detail] = down;
    await pass(50 * SECOND);
    delete site.answers[detail];
    site.answers[SUMMARIES.supervision] = up;
    await pass(MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 300, 330, 360]);
  });

  it('are asked at once after an outage, though a host whose page was left had failed', async () => {
    const site = openedBy('operator', { [routesOf('c017').detail]: down });
    const { detail } = routesOf('c212');
    const up = () => json(summaryNow('supervision'));
    site.source.watchHosts(['c212'], 'maintenance');
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(100 * SECOND);
    leave();
    await pass(100 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    await pass(20 * SECOND);
    site.answers[SUMMARIES.supervision] = up;
    await pass(70 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    site.answers[detail] = down;
    await pass(50 * SECOND);
    delete site.answers[detail];
    site.answers[SUMMARIES.supervision] = up;
    await pass(5 * MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 300, 330, 360]);
  });

  it('are asked at once after an outage, though /config had failed on the page of one', async () => {
    const { detail, config } = routesOf('c212');
    const site = openedBy('operator', { [config]: down });
    const up = () => json(summaryNow('supervision'));
    site.source.watchHosts(['c212'], 'maintenance');
    const leave = site.source.watchHosts(['c212'], 'page');
    await pass(100 * SECOND);
    leave();
    await pass(200 * SECOND - 1);
    site.answers[SUMMARIES.supervision] = down;
    await pass(40 * SECOND);
    site.answers[SUMMARIES.supervision] = up;
    await pass(40 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    site.answers[detail] = down;
    await pass(MINUTE);
    delete site.answers[detail];
    site.answers[SUMMARIES.supervision] = up;
    await pass(5 * MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 30, 60, 90, 390, 420, 450]);
  });

  it('keep their period after a refusal, though the summary answers again', async () => {
    const { detail } = routesOf('c212');
    const site = openedBy('operator', { [detail]: error(403, 'Forbidden') });
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(10 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    await pass(40 * SECOND);
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(5 * MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 300]);
  });

  it('are asked at once after an outage, though the clock was set back since the last', async () => {
    const { detail } = routesOf('c212');
    const site = openedBy('operator');
    /** The summary and the host fail for 50 s: when the host is asked, from here on. */
    const outage = async () => {
      const from = Date.now();
      // Those from before the clock was set back would look later.
      site.requests.length = 0;
      site.answers[SUMMARIES.supervision] = down;
      site.answers[detail] = down;
      await pass(50 * SECOND);
      delete site.answers[detail];
      site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
      await pass(MINUTE);
      return timesOf(site, detail, from);
    };
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(290 * SECOND);
    expect(await outage()).toEqual([10, 40, 70]);
    vi.setSystemTime(Date.now() - 60 * MINUTE);
    // The next tick, a second later, finds the new time, and the 5 minutes count from there.
    await pass(291 * SECOND);
    expect(await outage()).toEqual([10, 40, 70]);
  });

  it('have a failure that counts, though a turn over them takes minutes', async () => {
    const { names, answers } = inMaintenance(100, 0);
    for (const host of names) {
      answers[routesOf(host).detail] = late(2 * SECOND, down);
      answers[routesOf(host).events] = late(2 * SECOND, down);
    }
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    await pass(14 * MINUTE);
    for (const host of names) {
      const { reads } = detailOf(site, host);
      expect(holds(reads.supervision.failure), host).toBe(true);
      expect(reads.supervision.failure!.since, host).toBeLessThan(START + 7 * MINUTE);
    }
  });
});

describe('the watchers', () => {
  const { detail, events } = routesOf('c017');

  it('make one read of a host watched twice, as often as the page asks', async () => {
    const site = openedBy('operator');
    const leavePage = site.source.watchHosts(['c017'], 'page');
    site.source.watchHosts(['c017', 'c212'], 'maintenance');
    await pass(61 * SECOND);
    expect(timesOf(site, detail)).toEqual([0, 30, 60]);
    expect(timesOf(site, routesOf('c212').detail)).toEqual([0]);
    leavePage();
    // From the last answer: the page that leaves costs nothing.
    await pass(6 * MINUTE);
    expect(timesOf(site, detail)).toEqual([0, 30, 60, 360]);
  });

  it('put the host of a page before those that wait', async () => {
    const { names, answers } = inMaintenance(20, SECOND);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    await pass(3_500);
    const before = askedOfHosts(site).length;
    site.source.watchHosts(['n015'], 'page');
    await pass(2 * SECOND);
    const { detail: first, events: second } = routesOf('n015');
    expect(askedOfHosts(site).slice(before, before + 2)).toEqual([first, second]);
  });

  it('put a page that is due again before the hosts never read', async () => {
    const { names, answers } = inMaintenance(100, SECOND);
    const site = openedBy('operator', answers);
    site.source.watchHosts(names, 'maintenance');
    site.source.watchHosts(['n050'], 'page');
    await pass(MINUTE);
    const [first, second] = timesOf(site, routesOf('n050').detail);
    expect(first).toBe(0);
    expect(second).toBeGreaterThanOrEqual(30);
    expect(second).toBeLessThanOrEqual(33);
    expect(site.asked).not.toContain(routesOf('n099').detail);
  });

  it.each<[string, Answer, number]>([
    // c018 does not wait behind it.
    ['ends when it is given up', hang, 300],
    ['comes all the same', late(5 * SECOND, () => json(hostDetail('c017', 'marie'))), 6 * SECOND],
  ])('never show c017 under the name of c018: its answer %s', async (_, answer, ms) => {
    const site = await settled({
      [detail]: answer,
      [routesOf('c018').detail]: late(200, () => json(hostDetail('c018', 'jdoe'))),
    });
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(100);
    leave();
    site.source.watchHosts(['c018'], 'page');
    await pass(ms);
    expect(detailOf(site, 'c018').supervision?.maintenance?.by).toBe('jdoe');
    await pass(10 * SECOND);
    expect(detailOf(site, 'c018').supervision?.maintenance?.by).toBe('jdoe');
    expect(detailOf(site, 'c017')).toMatchObject({
      supervision: null,
      reads: { supervision: NO_ANSWER },
    });
  });

  it('read one host more alone, when a page replaces its list by a longer one', async () => {
    const { names, answers } = inMaintenance(10, SECOND);
    const site = openedBy('operator', answers);
    const leave = site.source.watchHosts(names.slice(0, 9), 'maintenance');
    // One of them is being read.
    await pass(5_500);
    leave();
    site.source.watchHosts(names, 'maintenance');
    await pass(MINUTE);
    const asked = askedOfHosts(site);
    expect(asked).toHaveLength(20);
    expect(new Set(asked).size).toBe(20);
  });

  it('find what was read less than 5 minutes before, and ask what is due only', async () => {
    const site = await settled();
    const from = Date.now();
    site.source.watchHosts(['c017'], 'page')();
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    leave();
    await pass(9 * SECOND);
    site.source.watchHosts(['c017'], 'page')();
    const again = site.source.watchHosts(['c017'], 'page');
    expect(detailOf(site, 'c017').supervision).not.toBeNull();
    await pass(21 * SECOND);
    expect(timesOf(site, detail, from)).toEqual([0, 30]);
    again();
    await pass(4 * MINUTE);
    expect(detailOf(site, 'c017').supervision).not.toBeNull();
    expect(timesOf(site, detail, from)).toEqual([0, 30]);
    await pass(MINUTE);
    expect(detailOf(site, 'c017')).toMatchObject({
      supervision: null,
      events: [],
      inventory: { ip: null },
      reads: { supervision: NO_ANSWER },
    });
    site.source.watchHosts(['c017'], 'page');
    await pass(0);
    expect(timesOf(site, detail, from)).toHaveLength(3);
  });

  it('read again a host that changed since its page last read it', async () => {
    const changes: Parameters<typeof summaryNow>[1] = {};
    const site = openedBy('operator', {
      [SUMMARIES.supervision]: () => json(summaryNow('supervision', changes)),
    });
    await pass(20 * SECOND);
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    changes.c017 = { state: 'maintenance', text: 'maintenance' };
    await pass(10 * SECOND);
    expect(timesOf(site, detail)).toEqual([20]);
    leave();
    site.source.watchHosts(['c017'], 'maintenance');
    await pass(5 * MINUTE);
    expect(timesOf(site, detail)).toEqual([20, 35, 335]);
  });

  describe('leave the maintenance of before on the page of the host', () => {
    const { detail: own, events: ownEvents } = routesOf('n001');
    const by = (site: Site) => detailOf(site, 'n001').supervision?.maintenance?.by ?? null;
    /** A page shows n001, in maintenance by jdoe, whose own routes then answer `then`. */
    async function shown(then: Answer) {
      const { states, answers } = inMaintenance(1, 0);
      const site = openedBy('operator', answers);
      await pass(SECOND);
      const leave = site.source.watchHosts(['n001'], 'page');
      await pass(10 * SECOND);
      expect(by(site)).toBe('jdoe');
      site.answers[own] = then;
      site.answers[ownEvents] = then;
      /** The reader goes to Now. */
      const goToNow = async () => {
        site.source.watchHosts(['n001'], 'maintenance');
        leave();
        await pass(0);
      };
      return { site, states, goToNow };
    }
    const byAlice = () => json(hostDetail('n001', 'alice'));

    it('though its own reads failed all along', async () => {
      const { site, states, goToNow } = await shown(down);
      states.n001 = 'ok';
      await pass(MINUTE);
      states.n001 = 'maintenance';
      await pass(MINUTE);
      // The page says that what it shows is old.
      expect(by(site)).toBe('jdoe');
      const before = askedOfHosts(site).length;
      site.answers[own] = late(SECOND, byAlice);
      site.answers[ownEvents] = () => json({ events: [] });
      await goToNow();
      expect(by(site)).toBeNull();
      await pass(2 * SECOND);
      expect(by(site)).toBe('alice');
      await pass(4 * MINUTE);
      expect(askedOfHosts(site).slice(before)).toEqual([own, ownEvents]);
    });

    it('though its checks changed after its state, with its own reads failing', async () => {
      const { site, states, goToNow } = await shown(down);
      states.n001 = 'ok';
      await pass(MINUTE);
      states.n001 = 'maintenance';
      await pass(MINUTE);
      const list = () => {
        const [listed] = supervisionList().hosts;
        return json({
          hosts: [
            { ...listed!, host: 'n001', state: 'maintenance', latched: false, failed: ['ssh'] },
          ],
        });
      };
      site.answers[SUPERVISION_HOSTS] = list;
      const before = timesOf(site, SUPERVISION_HOSTS).length;
      await pass(2 * MINUTE);
      expect(timesOf(site, SUPERVISION_HOSTS).length).toBeGreaterThan(before);
      await goToNow();
      expect(by(site)).toBeNull();
    });

    it('though its read was on its way as the page left', async () => {
      const { site, states, goToNow } = await shown(hang);
      states.n001 = 'ok';
      await pass(28 * SECOND);
      expect(site.requests.at(-1)!.out).toContain(own);
      await goToNow();
      expect(by(site)).toBeNull();
    });

    it('though its read, asked before the change, answered after it', async () => {
      const { site, states, goToNow } = await shown(() => json(hostDetail('n001', 'jdoe')));
      const summary = site.answers[SUMMARIES.supervision]!;
      site.answers[SUMMARIES.supervision] = late(10 * SECOND, summary);
      const asked = () => timesOf(site, own).length;
      expect(asked()).toBe(1);
      // At 31 s the host is due, and waits behind the summary, which says the change.
      await pass(20_500);
      expect(asked()).toBe(1);
      expect(site.requests.at(-1)!.out).toContain(SUMMARIES.supervision);
      states.n001 = 'ok';
      while (asked() === 1) await pass(100);
      expect(by(site)).toBe('jdoe');
      site.answers[own] = hang;
      await goToNow();
      expect(by(site)).toBeNull();
    });

    it('nor wait for the next snapshot to say so', async () => {
      const { site, states, goToNow } = await shown(down);
      states.n001 = 'ok';
      await pass(MINUTE);
      site.answers[own] = hang;
      while (site.snapshots.at(-1)!.now > Date.now() - 2 * SECOND) await pass(SECOND / 2);
      const last = site.snapshot();
      await goToNow();
      expect(site.snapshot()).not.toBe(last);
    });

    it('and ask no more when the page has read the host since the change', async () => {
      const { site, states, goToNow } = await shown(byAlice);
      states.n001 = 'error';
      await pass(MINUTE);
      const before = askedOfHosts(site).length;
      await goToNow();
      await pass(4 * MINUTE);
      expect(by(site)).toBe('alice');
      expect(askedOfHosts(site)).toHaveLength(before);
    });
  });

  it('leave no timer behind, and ask nothing more', async () => {
    const site = await settled();
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.leave();
    // They hold the source by themselves.
    await pass(MINUTE);
    expect(timesOf(site, detail, START + SECOND)).toEqual([0, 30, 60]);
    leave();
    leave();
    await pass(SECOND);
    expect(vi.getTimerCount()).toBe(0);
    site.asked.length = 0;
    await pass(10 * MINUTE);
    expect(site.asked).toEqual([]);
  });

  it('may leave as an answer comes', async () => {
    const site = await settled();
    const leave = site.source.watchHosts(['c017'], 'page');
    site.source.subscribe(() => leave());
    await pass(MINUTE);
    expect(timesOf(site, detail)).toHaveLength(1);
    expect(timesOf(site, events).length).toBeLessThanOrEqual(1);
  });
});

describe('the reads of a host stop', () => {
  const { detail } = routesOf('c017');

  it('while the tab is hidden, and run at once when it shows', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    site.asked.length = 0;
    site.hide(true);
    await pass(10 * MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
    expect(detailOf(site, 'c017').supervision).not.toBeNull();
    site.hide(false);
    await pass(SECOND);
    const { events, config, federator } = routesOf('c017');
    expect(askedOfHosts(site).sort()).toEqual([detail, events, config, federator].sort());
  });

  it('while the tab is hidden, and run at once however short that was', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    site.hide(true);
    await pass(5 * SECOND);
    site.hide(false);
    await pass(0);
    expect(timesOf(site, detail)).toEqual([1, 11]);
  });

  it('and give up the one on its way when the tab hides, which is asked once on return', async () => {
    const site = await settled({ [detail]: hang });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.hide(true);
    site.answers[detail] = late(SECOND, () => json(hostDetail('c017')));
    site.hide(false);
    await pass(20 * SECOND);
    expect(timesOf(site, detail)).toHaveLength(2);
    expect(detailOf(site, 'c017').reads.supervision.failure).toBeNull();
  });

  it('while the machine sleeps, and run at once when it wakes, but in maintenance', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    site.source.watchHosts(['c212'], 'maintenance');
    await pass(5 * SECOND);
    site.asked.length = 0;
    vi.setSystemTime(Date.now() + 2 * MINUTE);
    await pass(2 * SECOND);
    const { events, config, federator } = routesOf('c017');
    expect(askedOfHosts(site).sort()).toEqual([detail, events, config, federator].sort());
  });

  it('for good when the login is refused', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.session.refuse();
    site.asked.length = 0;
    site.source.watchHosts(['c018'], 'page');
    await pass(10 * MINUTE);
    expect(site.asked).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('for good when they find the login refused', async () => {
    const site = await settled();
    await pass(6 * SECOND);
    site.login(() => Promise.resolve('refused'));
    site.source.watchHosts(['c017'], 'page');
    await pass(20 * SECOND);
    expect(askedOfHosts(site)).toEqual([]);
    expect(detailOf(site, 'c017').reads.supervision).toEqual(NO_ANSWER);
  });

  it('for a viewer, who asks for none, until an operator logs in', async () => {
    const site = await settled({}, 'viewer');
    site.source.watchHosts(['c017'], 'page');
    await pass(MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
    site.become({ user: 'jdoe', role: 'operator' });
    await pass(SECOND);
    expect(askedOfHosts(site)).toHaveLength(4);
  });

  it('when the operator becomes a viewer, whose page has nothing of them', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    // One is on its way.
    site.answers[routesOf('c017').events] = hang;
    await pass(30 * SECOND);
    const before = detailOf(site, 'c017');
    expect(before.supervision).not.toBeNull();
    expect(before.inventory).toMatchObject({ ip: '10.10.0.17', ibIp: '10.20.0.17' });
    site.become({ user: 'akim', role: 'viewer' });
    expect(detailOf(site, 'c017')).toMatchObject({
      supervision: null,
      events: [],
      inventory: { ip: null, ibIp: null },
      reads: { supervision: NO_ANSWER, events: NO_ANSWER, config: NO_ANSWER, inventory: NO_ANSWER },
    });
    site.asked.length = 0;
    await pass(5 * MINUTE);
    expect(askedOfHosts(site)).toEqual([]);
    expect(detailOf(site, 'c017').reads.events).toEqual(NO_ANSWER);
  });
});

describe('a route of a host that fails', () => {
  const { detail, events, config } = routesOf('c017');

  it('keeps its data, and counts its failures as the lists do', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.answers[detail] = down;
    await pass(30 * SECOND);
    const first = detailOf(site, 'c017').reads.supervision;
    expect(first).toMatchObject({
      asOf: START + SECOND,
      failure: { kind: 'down', count: 1, since: START + SECOND },
    });
    expect(holds(first.failure)).toBe(false);
    await pass(30 * SECOND);
    const { reads, supervision } = detailOf(site, 'c017');
    expect(holds(reads.supervision.failure)).toBe(true);
    expect(reads.events.failure).toBeNull();
    expect(supervision).not.toBeNull();
    delete site.answers[detail];
    await pass(30 * SECOND);
    expect(detailOf(site, 'c017').reads.supervision.failure).toBeNull();
  });

  it('and waits behind the summary that answers again is asked once', async () => {
    const site = openedBy('operator', { [detail]: down });
    site.source.watchHosts(['c017'], 'page');
    await pass(10 * SECOND);
    site.answers[SUMMARIES.supervision] = down;
    await pass(30 * SECOND);
    site.answers[SUMMARIES.supervision] = late(200, () => json(summaryNow('supervision')));
    await pass(30 * SECOND);
    expect(timesOf(site, detail)).toEqual([0, 30, 60.2]);
  });

  it('and gives a lone 404 changes nothing until a second one', async () => {
    const site = await settled();
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    site.answers[detail] = absent;
    await pass(30 * SECOND);
    expect(detailOf(site, 'c017').reads.supervision.failure).toBeNull();
    await pass(30 * SECOND);
    const c017 = detailOf(site, 'c017');
    expect(c017.reads.supervision.failure?.kind).toBe('absent');
    expect(c017.supervision).toBeNull();
  });

  it.each(['page', 'maintenance'] as const)(
    'and hangs leaves its pack alone first, then its own route: c018 (%s) goes on',
    async (depth) => {
      const site = openedBy('operator', { [detail]: hang });
      site.source.watchHosts(['c017'], 'page');
      site.source.watchHosts(['c018'], depth);
      const back = (READ_TIMEOUT_MS + HUNG_WAIT_MS) / SECOND;
      await pass(back * SECOND - 1);
      expect(askedOfHosts(site).filter((path) => path.startsWith(SUPERVISION_HOSTS))).toEqual([
        detail,
      ]);
      // Nothing was sent for c018: it says so, and the federator answered meanwhile.
      expect(detailOf(site, 'c018').reads.supervision.failure).toMatchObject({
        message: 'Supervision took more than 35 seconds.',
        unasked: true,
      });
      expect(detailOf(site, 'c017').inventory.ip).toBe('10.10.0.17');
      await pass(5 * SECOND);
      expect(site.asked).toContain(events);
      await pass(30 * MINUTE);
      const read = timesOf(site, routesOf('c018').detail);
      expect(read.length).toBeGreaterThanOrEqual(depth === 'page' ? 10 : 5);
      const times = timesOf(site, SUMMARIES.supervision).filter((time) => time > back);
      const gaps = times.slice(1).map((time, i) => time - times[i]!);
      expect(Math.max(...gaps)).toBeLessThanOrEqual(66);
      expect(detailOf(site, 'c018').supervision).not.toBeNull();
      expect(detailOf(site, 'c017').reads.events.failure).toBeNull();
    }
  );

  it('and refuses the login is left alone with its pack for ten minutes', async () => {
    const site = await settled({ [detail]: refuse });
    site.source.watchHosts(['c017', 'c018'], 'page');
    await pass(9 * MINUTE);
    expect(askedOfHosts(site).filter((path) => path.startsWith(SUPERVISION_HOSTS))).toEqual([
      detail,
    ]);
  });

  it('with a body it cannot read says so, and the page goes on', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const site = await settled({
      [detail]: () => json({ summary: { last_probe: null }, probes: null }),
      [events]: () => json([]),
    });
    site.source.watchHosts(['c017'], 'page');
    await pass(SECOND);
    const { reads } = detailOf(site, 'c017');
    expect(reads.supervision.failure?.kind).toBe('unreadable');
    expect(reads.events.failure?.message).toBe('Supervision answered something BBUI cannot read.');
    expect(reads.inventory.failure).toBeNull();
    expect(logged).toHaveBeenCalledTimes(1);
  });

  it('of a site with no /config: no host asks it for a minute, then for an hour', async () => {
    const other = routesOf('c018').config;
    const site = await settled({ [config]: absent, [other]: absent });
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    expect(detailOf(site, 'c017')).toMatchObject({
      supervision: { config: null },
      reads: { config: { asOf: null, failure: { kind: 'absent' } } },
    });
    expect(detailOf(site, 'c017').supervision!.probes.length).toBeGreaterThan(5);
    leave();
    site.source.watchHosts(['c018'], 'page');
    const first = 1 + ABSENT_ONCE_MS / SECOND;
    await pass(ABSENT_MS);
    expect(timesOf(site, config)).toEqual([1]);
    expect(timesOf(site, other)).toEqual([first]);
    site.answers[other] = () => json(hostConfig);
    await pass(2 * MINUTE);
    expect(timesOf(site, other)).toEqual([first, first + ABSENT_MS / SECOND]);
    expect(detailOf(site, 'c018').supervision?.config).not.toBeNull();
  });

  it('of a site whose /config is a lone 404 gives it a minute later', async () => {
    const site = await settled({ [config]: absent });
    site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    delete site.answers[config];
    await pass(ABSENT_ONCE_MS);
    expect(timesOf(site, config)).toEqual([1, 61]);
    expect(detailOf(site, 'c017').supervision?.config).not.toBeNull();
  });

  it('says nothing more of /config once the pack no longer watches the host', async () => {
    const unknown = error(404, 'c017 is not a supervised host');
    const other = routesOf('c018').config;
    // Taken out of the pack between its detail and its configuration.
    const site = await settled({ [config]: unknown });
    site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    site.answers[detail] = unknown;
    site.source.watchHosts(['c018'], 'page');
    await pass(20 * SECOND);
    expect(site.asked).not.toContain(other);
    await pass(10 * SECOND);
    expect(timesOf(site, detail)).toEqual([1, 31]);
    expect(timesOf(site, other)).toEqual([31]);
  });

  it('forgets that a site had no /config when the pack comes back', async () => {
    const site = await settled({ [config]: absent });
    site.source.watchHosts(['c017'], 'page');
    // Twice: for an hour.
    await pass(70 * SECOND);
    expect(timesOf(site, config)).toEqual([1, 61]);
    site.answers[SUMMARIES.supervision] = absent;
    await pass(70 * SECOND);
    delete site.answers[config];
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(MINUTE);
    expect(detailOf(site, 'c017').supervision?.config).not.toBeNull();
  });

  it.each([
    ['404', absent],
    ['403', error(403, 'Forbidden')],
  ])(
    'and gives a first %s to a page is asked again soon, whatever its period',
    async (_, answer) => {
      const { federator } = routesOf('c017');
      const site = await settled({ [federator]: answer });
      site.source.watchHosts(['c017'], 'page');
      await pass(5 * SECOND);
      delete site.answers[federator];
      await pass(30 * SECOND);
      expect(timesOf(site, federator)).toEqual([1, 31]);
      expect(detailOf(site, 'c017').inventory.ip).toBe('10.10.0.17');
    }
  );

  it('for a host the pack does not watch says nothing of /config', async () => {
    const unknown = error(404, 'c017 is not a supervised host');
    const site = await settled({ [detail]: unknown, [events]: unknown, [config]: unknown });
    const leave = site.source.watchHosts(['c017'], 'page');
    await pass(5 * SECOND);
    const c017 = detailOf(site, 'c017');
    expect(c017.supervision).toBeNull();
    expect(c017.reads.supervision.failure).toMatchObject({
      kind: 'absent',
      message: 'c017 is not a supervised host',
    });
    leave();
    site.source.watchHosts(['c018'], 'page');
    await pass(5 * SECOND);
    expect(detailOf(site, 'c018').supervision?.config).not.toBeNull();
  });
});

it('reads on when the clock of the browser is set back', async () => {
  const site = await settled();
  site.source.watchHosts(['c212'], 'maintenance');
  await pass(10 * SECOND);
  vi.setSystemTime(Date.now() - 60 * MINUTE);
  await pass(5 * SECOND);
  site.asked.length = 0;
  await pass(10 * MINUTE + 5 * SECOND);
  expect(site.asked.filter((path) => path === routesOf('c212').detail).length).toBe(2);
});
