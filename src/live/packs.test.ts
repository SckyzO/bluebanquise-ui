import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Role } from '../app/role';
import { LIVE_DEFAULTS } from '../config';
import type { FailureKind, PackId, Snapshot } from '../data/model';
import { outagesOf } from '../data/outages';
import { isInstalled, leftOutPacks } from '../data/packs';
import { ReadError } from '../data/readError';
import { servicesOf } from '../data/services';
import { unsignedSilence } from '../data/silences';
import type { AmSilenceV2, PackJob } from '../data/wire';
import { browserClock } from './clock';
import silences from './fixtures/silences.json';
import {
  absent,
  ALERTS,
  down,
  hang,
  HOSTS,
  json,
  liveSite,
  opened,
  OPERATION_JOBS,
  PENDING,
  PROBE_GROUPS,
  PROBE_SCRIPTS,
  QUERY,
  RANGE,
  refuse,
  RULES,
  SILENCES,
  SLURM_HOSTS,
  SLURM_JOBS,
  SUMMARIES,
  summaryNow,
  SUPERVISION_HOSTS,
  supervisionList,
  type Answer,
} from './fixtures/site';
import { HUNG_WAIT_MS, READ_TIMEOUT_MS, REFUSED_WAIT_MS, type Http } from './http';
import { ABSENT_MS, ABSENT_ONCE_MS, createPacks, LISTS_AFTER_MS } from './packs';

const START = Date.parse('2026-12-23T10:00:00Z');
const SECOND = 1_000;
const MINUTE = 60_000;
const LISTS = [SUPERVISION_HOSTS, OPERATION_JOBS, SLURM_HOSTS, SLURM_JOBS];
const OF_SLURM = [SUMMARIES.slurm, SLURM_HOSTS, SLURM_JOBS];
const OF_OPERATION = [SUMMARIES.operation, OPERATION_JOBS];
const REFUSED = 'Slurm refused a login that BBUI accepts.';
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

beforeEach(() => {
  vi.useFakeTimers({ now: START });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

type Site = ReturnType<typeof opened>;

/** A site that someone of this role looks at. */
function openedBy(role: Role, first: Record<string, Answer> = {}, site = liveSite()): Site {
  site.become({ user: 'jdoe', role });
  return opened(first, site);
}
/** When each of these was asked, in seconds since the page opened. */
const timesOf = ({ requests }: Site, ...paths: string[]) =>
  requests.filter(({ path }) => paths.includes(path)).map(({ at }) => (at - START) / SECOND);
const hostOf = (s: Snapshot, name: string) => s.hosts.find((h) => h.name === name)!;
const every = (seconds: number, last: number) =>
  Array.from({ length: Math.floor(last / seconds) + 1 }, (_, i) => i * seconds);
const answerAll = (site: Site, urls: string[], answer: Answer) => {
  for (const url of urls) site.answers[url] = answer;
};

describe('the reads of the packs', () => {
  it('are each at its own period, for an operator', async () => {
    const site = openedBy('operator');
    await pass(2 * MINUTE);
    for (const url of [...Object.values(SUMMARIES), OPERATION_JOBS, SLURM_HOSTS, SLURM_JOBS]) {
      expect(timesOf(site, url), url).toEqual(every(30, 120));
    }
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 120]);
    expect(site.asked).not.toContain(PROBE_GROUPS);
  });

  it('take the probes not checked of the list, where the pack gives them', async () => {
    const { snapshot, answers } = openedBy('operator', {
      [SUPERVISION_HOSTS]: () => json(supervisionList({ c017: { not_checked: ['x'] } })),
    });
    await pass(2 * SECOND);
    expect(hostOf(snapshot(), 'c017').notChecked).toEqual(['x']);
    // Today's packs have no such field.
    answers[SUPERVISION_HOSTS] = () => json(supervisionList());
    await pass(2 * MINUTE);
    expect(hostOf(snapshot(), 'c017').notChecked).toEqual([]);
    expect(snapshot().reads.supervisionHosts.failure).toBeNull();
  });

  it.each([[null], ['x'], [7], [{ x: 1 }], [[1]]])(
    'cannot read a list whose probes not checked are %j',
    async (not_checked) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { snapshot } = openedBy('operator', {
        [SUPERVISION_HOSTS]: () =>
          json(supervisionList({ c017: { not_checked: not_checked as never } })),
      });
      await pass(2 * SECOND);
      expect(snapshot().reads.supervisionHosts.failure).toMatchObject({ kind: 'unreadable' });
    }
  );

  it('are the summaries alone, for a viewer', async () => {
    const site = openedBy('viewer');
    await pass(2 * MINUTE);
    for (const url of Object.values(SUMMARIES)) {
      expect(timesOf(site, url), url).toEqual(every(30, 120));
    }
    for (const url of LISTS) expect(site.asked).not.toContain(url);
  });

  it('give the hosts, the tiles and the actions of the pages', async () => {
    const { snapshot } = openedBy('operator');
    await pass(2 * SECOND);
    const { sources, actions } = snapshot();
    expect(hostOf(snapshot(), 'c017')).toMatchObject({
      packs: { supervision: 'error', operation: 'ok', slurm: 'maintenance' },
      failed: ['ssh_check_dmesg_errors'],
      latched: true,
      power: 'on',
      slurmReason: 'supervision: ssh_check_dmesg_errors',
      partitions: ['cpu', 'interactive', 'preempt'],
    });
    expect(hostOf(snapshot(), 'c212').power).toBe('off');
    expect(hostOf(snapshot(), 'mg1').slurm).toBeNull();
    expect(sources.supervision).toMatchObject({ failure: null });
    expect(sources.supervision.text).toBe('3 ok, 2 error, 1 maintenance');
    expect(actions.map((a) => [a.pack, a.action])).toEqual([
      ['operation', 'power off'],
      ['slurm', 'drain'],
    ]);
  });

  it("read Slurm's times in the zone of its server", async () => {
    const slurm = { ...LIVE_DEFAULTS.slurm, timeZone: 'Asia/Tokyo' };
    const { snapshot } = openedBy('operator', {}, liveSite({ ...LIVE_DEFAULTS, slurm }));
    await pass(2 * SECOND);
    expect(hostOf(snapshot(), 'c212').slurmReasonAt).toBe(Date.parse('2026-12-23T08:00:00+09:00'));
  });

  it('stop while the tab is hidden, and run at once when it shows', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    site.asked.length = 0;
    site.hide(true);
    await pass(10 * MINUTE);
    expect([...new Set(site.asked)].sort()).toEqual([ALERTS, SILENCES].sort());
    site.asked.length = 0;
    site.hide(false);
    await pass(0);
    for (const url of [...Object.values(SUMMARIES), ...LISTS]) {
      expect(
        site.asked.filter((one) => one === url),
        url
      ).toHaveLength(1);
    }
  });

  it.each<[string, Answer]>([
    ['of another pack', () => json(summaryNow('slurm'))],
    ['of another contract', () => json({ ...summaryNow('supervision'), contract: 2 })],
    ['with a list of hosts', () => json({ ...summaryNow('supervision'), hosts: [] })],
  ])('take a summary %s for no answer', async (_, answer) => {
    const { snapshot, asked } = openedBy('operator', { [SUMMARIES.supervision]: answer });
    await pass(2 * SECOND);
    expect(snapshot().reads.supervisionSummary).toMatchObject({
      asOf: null,
      failure: {
        kind: 'unreadable',
        message: 'Supervision answered something BBUI cannot read.',
      },
    });
    expect(asked).not.toContain(SUPERVISION_HOSTS);
  });

  it('take a summary with a broken host for no answer, and the page goes on', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const broken = { ...summaryNow('slurm'), hosts: { c017: { state: 'ok', as_of: 1 } } };
    const { snapshot } = openedBy('operator', { [SUMMARIES.slurm]: () => json(broken) });
    await pass(2 * SECOND);
    expect(snapshot().reads.slurmSummary.failure).toMatchObject({ kind: 'unreadable' });
    expect(snapshot().hosts).toHaveLength(6);
    expect(error).toHaveBeenCalledTimes(1);
  });
});

describe('a pack that hangs', () => {
  it('leaves the others on time, and is asked again two minutes after it was given up', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    answerAll(site, OF_OPERATION, hang);
    await pass(209 * SECOND);
    for (const url of [SUMMARIES.supervision, SUMMARIES.slurm, SLURM_HOSTS]) {
      expect(timesOf(site, url), url).toEqual(every(30, 210));
    }
    expect(timesOf(site, ALERTS)).toEqual(every(10, 210));
    // The first two answered. One hangs from 30 s to 65 s, and none goes out in the wait after.
    expect(timesOf(site, ...OF_OPERATION)).toEqual([0, 0, 30, 65 + HUNG_WAIT_MS / SECOND]);
    const { reads } = site.snapshot();
    for (const read of [reads.operationSummary, reads.operationJobs]) {
      expect(read.failure?.message).toBe('Operation took more than 35 seconds.');
    }
    expect(outagesOf(site.snapshot()).map(({ name }) => name)).toEqual(['Operation']);
  });

  it('leaves one of the six connections of a browser free, whatever else hangs', async () => {
    const site = liveSite();
    const hanging = [...Object.values(SUMMARIES), ...LISTS, HOSTS, PENDING, QUERY, RANGE, RULES];
    const all = openedBy('operator', Object.fromEntries(hanging.map((url) => [url, hang])), site);
    site.source.rules.subscribe(() => {});
    for (const metric of ['cpu', 'memory', 'temperature', 'powerW'] as const) {
      site.source
        .queryRange({ metric, host: 'c017', start: 0, end: MINUTE, stepMs: 5_000 })
        .catch(() => {});
    }
    await pass(5 * MINUTE);
    const held = all.requests.map(({ out }) => out.filter((path) => hanging.includes(path)));
    expect(Math.max(...held.map((out) => out.length))).toBe(5);
    expect(timesOf(all, ALERTS)).toEqual(every(10, 300));
  });

  it.each<[string, PackId]>([
    // Asked before it, Supervision answers meanwhile.
    ['Operation', 'operation'],
    ['Supervision', 'supervision'],
  ])(
    'holds both places with the federator, %s: Slurm waits, with no failure',
    async (name, pack) => {
      const site = openedBy('operator', { [HOSTS]: hang, [SUMMARIES[pack]]: hang });
      await pass(READ_TIMEOUT_MS - SECOND);
      expect(timesOf(site, ...OF_SLURM)).toEqual([]);
      await pass(3 * SECOND);
      expect(timesOf(site, ...OF_SLURM)).toEqual([35, 35, 35]);
      expect(site.snapshot().sources.slurm).toMatchObject({ failure: null });
      for (const { reads } of site.snapshots) expect(reads.slurmSummary.failure).toBeNull();
      expect(outagesOf(site.snapshot()).map(({ name }) => name)).toEqual([
        "The cluster's host list",
        name,
      ]);
    }
  );
});

describe('the state of a pack', () => {
  const PACK_IDS = ['supervision', 'operation', 'slurm'] as const;
  const stateOf = (site: Site, pack: PackId) =>
    servicesOf(site.snapshot(), { canRead: true, hasLoki: true }).find(({ id }) => id === pack)!
      .state;
  /** Its states one after the other over this time, looked at every five seconds. */
  async function statesOver(site: Site, pack: PackId, seconds: number) {
    const states = [stateOf(site, pack)];
    for (let i = 0; i < seconds; i += 5) {
      await pass(5 * SECOND);
      const state = stateOf(site, pack);
      if (state !== states.at(-1)) states.push(state);
    }
    return states;
  }

  it.each(
    PACK_IDS.flatMap((pack) => [[pack, 'fails', down] as const, [pack, 'hangs', hang] as const])
  )('goes from well to down when %s %s, and stays down', async (pack, _how, answer) => {
    const site = openedBy('operator');
    await pass(SECOND);
    site.answers[SUMMARIES[pack]] = answer;
    expect(await statesOver(site, pack, 600)).toEqual(['ok', 'down']);
  });

  it.each(PACK_IDS)('is old while %s answers with the data of before, then down', async (pack) => {
    const site = openedBy('operator');
    const frozen = summaryNow(pack);
    site.answers[SUMMARIES[pack]] = () => json(frozen);
    await pass(SECOND);
    // Old after three of its own periods, which are half an hour for Supervision.
    const old = frozen.as_of + 3 * frozen.refresh - START / SECOND;
    expect(await statesOver(site, pack, old - 10)).toEqual(['ok']);
    expect(await statesOver(site, pack, 60)).toEqual(['ok', 'old']);
    site.answers[SUMMARIES[pack]] = down;
    expect(await statesOver(site, pack, 600)).toEqual(['old', 'down']);
  });
});

describe('a list that fails while the summary of its pack is good', () => {
  /** A 502 that takes `ms` to come, as behind a proxy that waits for the pack. */
  const slow502 =
    (ms: number): Answer =>
    async (query, signal) => {
      await pause(ms);
      return down(query, signal);
    };
  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
  const CYCLES = 30 * MINUTE;
  const gaps = (times: number[]) => times.slice(1).map((time, i) => time - times[i]!);

  it.each<[string, PackId]>([
    [SLURM_HOSTS, 'slurm'],
    [SLURM_JOBS, 'slurm'],
    [OPERATION_JOBS, 'operation'],
    [SUPERVISION_HOSTS, 'supervision'],
  ])(
    'and hangs, %s: the first wait is of the pack, the next ones of the list',
    async (url, pack) => {
      const site = openedBy('operator', { [url]: hang });
      // The summary comes back first, then the other list, then the one that hung.
      const back = (READ_TIMEOUT_MS + HUNG_WAIT_MS) / SECOND;
      await pass(back * SECOND - SECOND);
      const all = [SUMMARIES[pack], ...LISTS.filter((one) => one.startsWith(`/webui/${pack}/`))];
      const others = all.filter((one) => one !== url);
      const before = timesOf(site, ...all).length;
      await pass(3 * SECOND);
      const asked = site.requests.filter(({ path }) => all.includes(path)).slice(before);
      expect(asked.map(({ path }) => path)).toEqual([...others, url]);
      expect(timesOf(site, url)).toEqual([0, back + 2]);

      site.snapshots.length = 0;
      await pass(CYCLES);
      for (const one of others) {
        const times = timesOf(site, one).filter((time) => time >= back);
        expect(Math.max(...gaps(times)), one).toBeLessThanOrEqual(65);
        expect(times.at(-1), one).toBeGreaterThan(back + CYCLES / SECOND - 65);
      }
      // It alone is left alone, for as long as it hangs.
      const again = timesOf(site, url).slice(1);
      expect(again.length).toBeGreaterThanOrEqual(11);
      expect(new Set(gaps(again))).toEqual(new Set([back]));
      const read = { [SLURM_HOSTS]: 'slurmJobs', [SLURM_JOBS]: 'slurmHosts' } as const;
      for (const s of site.snapshots) {
        expect(s.reads[`${pack}Summary`].failure).toBeNull();
        if (url in read) expect(s.reads[read[url as keyof typeof read]].failure).toBeNull();
        for (const host of s.hosts) expect(host.packs[pack]).not.toBe('unknown');
      }
    }
  );

  it('and hangs, with a summary 20 s behind each time: no host turns gray after the first wait', async () => {
    const behind = () => {
      const summary = summaryNow('slurm');
      const as_of = Date.now() / 1000 - 20;
      const read = Object.entries(summary.hosts).map(([name, h]) => [name, { ...h, as_of }]);
      return json({ ...summary, as_of, hosts: Object.fromEntries(read) });
    };
    const site = openedBy('operator', { [SLURM_HOSTS]: hang, [SUMMARIES.slurm]: behind });
    await pass(READ_TIMEOUT_MS + HUNG_WAIT_MS + 2 * SECOND);
    site.snapshots.length = 0;
    await pass(CYCLES);
    for (const s of site.snapshots) {
      for (const host of s.hosts) expect(host.packs.slurm).not.toBe('unknown');
    }
  });

  it('and hangs with everything else: the pack is left alone each time, as at first', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    answerAll(site, OF_SLURM, hang);
    await pass(CYCLES);
    // The summary alone goes, once per wait.
    expect(timesOf(site, SLURM_HOSTS, SLURM_JOBS)).toEqual([0, 0]);
    const cycle = (READ_TIMEOUT_MS + HUNG_WAIT_MS) / SECOND;
    expect(timesOf(site, SUMMARIES.slurm)).toEqual([0, ...every(cycle, 1770).map((s) => 30 + s)]);
  });

  it('and refuses the login: the summary is asked again after each wait', async () => {
    const site = openedBy('operator', { [SLURM_HOSTS]: refuse });
    await pass(CYCLES + 5 * SECOND);
    expect(timesOf(site, SLURM_HOSTS)).toEqual([0, 601, 1202, 1803]);
    expect(timesOf(site, SUMMARIES.slurm)).toEqual([0, 600, 1201, 1802]);
  });

  it.each([
    ['in 32 s', 32 * SECOND],
    ['in 30 s', 30 * SECOND],
    ['in 1 s', SECOND],
  ])('and is a 502 %s: the summary goes on, and its nodes keep their state', async (_, ms) => {
    const site = openedBy('operator', { [SLURM_HOSTS]: slow502(ms) });
    await pass(CYCLES);
    const summaries = timesOf(site, SUMMARIES.slurm);
    expect(Math.max(...gaps(summaries))).toBeLessThanOrEqual(30 + ms / SECOND);
    for (const s of site.snapshots.slice(5)) {
      expect(s.reads.slurmSummary.failure).toBeNull();
      expect(hostOf(s, 'c018').packs.slurm).toBe('ok');
    }
    expect(site.snapshot().reads.slurmHosts.failure).toMatchObject({ kind: 'down' });
  });

  // Healthy for the others: only this pack says otherwise.
  const PUT_ASIDE = {
    slurm: { state: 'maintenance', text: 'drained: [jdoe] DIMM swap' },
    operation: { state: 'error', text: 'BMC error: timeout' },
  } as const;
  const aside = (pack: 'slurm' | 'operation') => ({
    [SUMMARIES[pack]]: () => json(summaryNow(pack, { c018: PUT_ASIDE[pack] })),
  });

  it.each([
    ['hangs', SLURM_HOSTS, 'slurm', hang, ['maintenance', 'unknown']],
    ['hangs', OPERATION_JOBS, 'operation', hang, ['error']],
    ['refuses the login', SLURM_HOSTS, 'slurm', refuse, ['maintenance', 'unknown']],
    ['is a 502', SLURM_HOSTS, 'slurm', down, ['maintenance']],
  ] as const)(
    'and %s, %s: the state of the hosts still counts the pack, whose summary answers',
    async (_, url, pack, answer, states) => {
      const site = openedBy('operator', { ...aside(pack), [url]: answer });
      await pass(SECOND);
      site.snapshots.length = 0;
      await pass(CYCLES);
      const seen = new Set(site.snapshots.map((s) => hostOf(s, 'c018').fed));
      expect([...seen].sort()).toEqual(states);
      for (const s of site.snapshots) expect(leftOutPacks(s)).toEqual([]);
    }
  );

  it('and hangs with its whole pack: the state does without it once the summary hangs', async () => {
    const site = openedBy('operator', aside('slurm'));
    await pass(SECOND);
    // The summary answers once more, and the list after it hangs first.
    site.answers[SLURM_HOSTS] = hang;
    await pass(31 * SECOND);
    answerAll(site, OF_SLURM, hang);
    await pass(READ_TIMEOUT_MS);
    expect(leftOutPacks(site.snapshot())).toEqual([]);
    await pass(HUNG_WAIT_MS + READ_TIMEOUT_MS);
    site.snapshots.length = 0;
    await pass(CYCLES);
    for (const s of site.snapshots) {
      expect(leftOutPacks(s)).toEqual(['Slurm']);
      expect(hostOf(s, 'c018').fed).toBe('ok');
    }
  });

  it('and hangs after its summary was a 502: the state goes on without the pack', async () => {
    const site = openedBy('operator', aside('slurm'));
    await pass(SECOND);
    site.answers[SUMMARIES.slurm] = down;
    await pass(61 * SECOND);
    expect(leftOutPacks(site.snapshot())).toEqual(['Slurm']);
    site.answers[SLURM_HOSTS] = hang;
    site.snapshots.length = 0;
    await pass(CYCLES);
    for (const s of site.snapshots) expect(leftOutPacks(s)).toEqual(['Slurm']);
  });

  it.each([
    ['before', true],
    ['after', false],
  ])('and hangs, with one lone 502 of the summary %s: the pack stays in', async (_, before) => {
    const good = aside('slurm')[SUMMARIES.slurm]!;
    const site = openedBy('operator', {
      ...aside('slurm'),
      ...(!before && { [SLURM_HOSTS]: hang }),
    });
    await pass(SECOND);
    let left = 1;
    site.answers[SUMMARIES.slurm] = (query, signal) => (left-- > 0 ? down : good)(query, signal);
    if (before) {
      // The list, asked beside the summary's 502, hangs before the next summary goes.
      site.answers[SLURM_HOSTS] = hang;
    }
    site.snapshots.length = 0;
    await pass(CYCLES);
    expect(left).toBeLessThan(0);
    for (const s of site.snapshots) {
      expect(leftOutPacks(s)).toEqual([]);
      expect(hostOf(s, 'c018').fed).not.toBe('ok');
    }
  });

  it('and hangs while the summary is refused: the state goes on without the pack', async () => {
    const site = openedBy('operator', aside('slurm'));
    await pass(SECOND);
    site.answers[SUMMARIES.slurm] = () => json({ error: 'Forbidden' }, 403);
    site.answers[SLURM_HOSTS] = hang;
    await pass(31 * SECOND);
    site.snapshots.length = 0;
    await pass(CYCLES);
    for (const s of site.snapshots) expect(leftOutPacks(s)).toEqual(['Slurm']);
  });

  it('and is a slow 502 with the other list: the summary goes before the one that waits', async () => {
    const site = openedBy('operator', {
      [SLURM_HOSTS]: slow502(30 * SECOND),
      [SLURM_JOBS]: slow502(30 * SECOND),
    });
    await pass(CYCLES);
    expect(Math.max(...gaps(timesOf(site, SUMMARIES.slurm)))).toBeLessThanOrEqual(60);
  });

  it('and is a slow 502: the other list, which waits for it, is read all the same', async () => {
    const site = openedBy('operator', { [SLURM_HOSTS]: slow502(30 * SECOND) });
    await pass(CYCLES);
    expect(Math.max(...gaps(timesOf(site, SLURM_JOBS)))).toBeLessThanOrEqual(90);
    for (const s of site.snapshots) expect(s.reads.slurmJobs.failure).toBeNull();
  });
});

describe('a pack that refuses a good login', () => {
  const failuresOf = ({ reads }: Snapshot) =>
    [reads.slurmSummary, reads.slurmHosts, reads.slurmJobs].map((read) => read.failure);

  it('is asked once in 10 minutes, and all its reads say why', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    answerAll(site, OF_SLURM, refuse);
    await pass(30 * SECOND);
    for (const failure of failuresOf(site.snapshot())) {
      expect(failure).toMatchObject({ kind: 'down', message: REFUSED, refusedLogin: true });
    }
    expect(outagesOf(site.snapshot())).toMatchObject([
      { name: 'Slurm', why: REFUSED, answers: true },
    ]);
    // Neither the tab nor the role brings a request forward.
    site.hide(true);
    site.hide(false);
    site.become({ user: 'jdoe', role: 'viewer' });
    site.become({ user: 'jdoe', role: 'operator' });
    await pass(REFUSED_WAIT_MS - 2 * SECOND);
    expect(timesOf(site, ...OF_SLURM)).toEqual([0, 0, 0, 30]);
    answerAll(site, [SLURM_HOSTS, SLURM_JOBS], () => json({ hosts: [], jobs: [], as_of: 0 }));
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm'));
    await pass(35 * SECOND);
    expect(failuresOf(site.snapshot())).toEqual([null, null, null]);
  });

  it('and has recovered is not left alone again when the clock goes back', async () => {
    const site = openedBy('operator', { [SUMMARIES.slurm]: refuse });
    await pass(SECOND);
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm'));
    await pass(REFUSED_WAIT_MS + 10 * MINUTE);
    expect(failuresOf(site.snapshot())).toEqual([null, null, null]);
    vi.setSystemTime(Date.now() - 60 * MINUTE);
    site.requests.length = 0;
    site.snapshots.length = 0;
    await pass(2 * MINUTE);
    expect(timesOf(site, SUMMARIES.slurm).length).toBeGreaterThanOrEqual(4);
    for (const s of site.snapshots) expect(failuresOf(s)).toEqual([null, null, null]);
  });

  it('is asked once too when it never answered', async () => {
    const site = openedBy('operator', { [SUMMARIES.slurm]: refuse });
    await pass(REFUSED_WAIT_MS - SECOND);
    expect(timesOf(site, ...OF_SLURM)).toEqual([0]);
    expect(isInstalled(site.snapshot().sources.slurm)).toBe(true);
  });
});

describe('a pack that is not installed', () => {
  it('is asked its summary only, and the rest once it answers', async () => {
    const site = openedBy('operator', { [SUMMARIES.slurm]: absent });
    await pass(MINUTE + SECOND);
    expect(timesOf(site, ...OF_SLURM)).toEqual([0, 30, 60]);
    expect(isInstalled(site.snapshot().sources.slurm)).toBe(false);
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm'));
    await pass(30 * SECOND);
    expect(timesOf(site, SLURM_HOSTS)).toEqual([90]);
    expect(timesOf(site, SLURM_JOBS)).toEqual([90]);
    expect(isInstalled(site.snapshot().sources.slurm)).toBe(true);
    expect(hostOf(site.snapshot(), 'c018').slurm).toBe('alloc');
  });

  it.each<[string, PackId, number]>([
    ['Slurm, which never answered,', 'slurm', 0],
    ['Slurm, which had answered,', 'slurm', 1],
    ['Supervision, which never answered,', 'supervision', 0],
    ['Supervision, which had answered,', 'supervision', 1],
  ])('stays so when nothing answers in its place: %s until a 401', async (_, pack, before) => {
    const url = SUMMARIES[pack];
    const site = openedBy('operator', { ...(before === 0 && { [url]: absent }) });
    await pass(2 * SECOND);
    if (before > 0) {
      expect(hostOf(site.snapshot(), 'c018').packs).toHaveProperty(pack);
      site.answers[url] = absent;
      // The first 404 may be of an Apache that reloads.
      await pass(30 * SECOND);
      expect(isInstalled(site.snapshot().sources[pack])).toBe(true);
      expect(site.snapshot().sources[pack].failure).toBeNull();
      await pass(30 * SECOND);
    }
    expect(isInstalled(site.snapshot().sources[pack])).toBe(false);
    site.snapshots.length = 0;
    site.answers[url] = hang;
    await pass(READ_TIMEOUT_MS + 30 * SECOND);
    site.answers[url] = down;
    await pass(HUNG_WAIT_MS + 30 * SECOND);
    for (const s of site.snapshots) {
      expect(isInstalled(s.sources[pack])).toBe(false);
      expect(outagesOf(s)).toEqual([]);
      for (const host of s.hosts) expect(host.packs).not.toHaveProperty(pack);
    }
    site.answers[url] = refuse;
    await pass(31 * SECOND);
    const after = site.snapshot();
    expect(isInstalled(after.sources[pack])).toBe(true);
    // The data of before the 404 does not come back.
    expect(after.sources[pack]).toMatchObject({
      asOf: 0,
      text: '',
      failure: { kind: 'down', refusedLogin: true },
    });
    const packs = pack === 'supervision' ? 'unknown' : undefined;
    expect(hostOf(after, 'c018').packs[pack]).toBe(packs);
  });

  it('comes back without the lists of before, until they answer', async () => {
    const site = openedBy('operator');
    await pass(2 * SECOND);
    expect(hostOf(site.snapshot(), 'c212').slurmReason).not.toBe('');
    site.answers[SUMMARIES.slurm] = absent;
    await pass(MINUTE);
    expect(isInstalled(site.snapshot().sources.slurm)).toBe(false);
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm'));
    answerAll(site, [SLURM_HOSTS, SLURM_JOBS], down);
    await pass(31 * SECOND);
    expect(hostOf(site.snapshot(), 'c212')).toMatchObject({ slurm: 'drain', slurmReason: '' });
    expect(site.snapshot().reads.slurmHosts.asOf).toBeNull();
    expect(site.snapshot().actions.map((a) => a.pack)).toEqual(['operation']);
  });
});

describe("Supervision's list", () => {
  const OK = { state: 'ok', text: 'ok' } as const;
  const PING = { state: 'error', text: 'failed: check_ping' } as const;
  const healthy = () => json(summaryNow('supervision', { c017: OK }));
  const quiet = () => json(supervisionList({ c017: { state: 'ok', latched: false, failed: [] } }));

  it('is read at once when the summary changes a host, and once for several', async () => {
    const site = openedBy('operator', {
      [SUMMARIES.supervision]: healthy,
      [SUPERVISION_HOSTS]: quiet,
    });
    await pass(2 * SECOND);
    expect(hostOf(site.snapshot(), 'c017')).toMatchObject({ failed: [], latched: false });
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision', { c017: PING }));
    site.answers[SUPERVISION_HOSTS] = () => json(supervisionList({ c017: { latched: true } }));
    await pass(30 * SECOND);
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 30]);
    expect(hostOf(site.snapshot(), 'c017')).toMatchObject({
      failed: ['check_ping'],
      latched: true,
    });
    // The summaries of after have another `as_of`, and nothing else.
    await pass(2 * MINUTE);
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 30, 150]);
    site.answers[SUMMARIES.supervision] = () =>
      json(summaryNow('supervision', { c017: PING, c018: PING, g042: PING, mg1: PING }));
    await pass(MINUTE);
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 30, 150, 180]);
  });

  it.each([
    ['a host changes its text alone', { c017: { state: 'error', text: 'failed: a' } as const }],
    ['a host goes', { c018: null }],
  ])('is read at once when %s', async (_, changes) => {
    const site = openedBy('operator');
    await pass(2 * SECOND);
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision', changes));
    await pass(30 * SECOND);
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 30]);
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision'));
    await pass(30 * SECOND);
    expect(timesOf(site, SUPERVISION_HOSTS)).toEqual([0, 30, 60]);
  });

  it('is not asked for a viewer when the summary changes', async () => {
    const site = openedBy('viewer', { [SUMMARIES.supervision]: healthy });
    await pass(2 * SECOND);
    site.answers[SUMMARIES.supervision] = () => json(summaryNow('supervision', { c017: PING }));
    await pass(MINUTE);
    expect(hostOf(site.snapshot(), 'c017')).toMatchObject({
      failed: ['check_ping'],
      latched: false,
    });
    expect(site.asked).not.toContain(SUPERVISION_HOSTS);
  });
});

describe("Slurm's jobs", () => {
  const SILENT = { state: 'error', text: 'idle* (not responding): [jdoe] DIMM B2 swap' } as const;
  const startedAt = () => Math.floor(Date.now() / 1000) - 2;
  const resumed = () => {
    const at = startedAt();
    return json({
      jobs: [
        {
          job: 'r1',
          action: 'resume',
          hosts: 'c212',
          by: 'jdoe',
          state: 'success',
          message: 'c212 resumed',
          started: at,
          ended: at + 1,
          results: { c212: { ok: true, detail: 'c212 resumed' } },
        },
      ],
    });
  };
  // Its first answer takes 10 s: the list is then read 10 s after each summary.
  const lateAt = (answer: () => Response) => async () => {
    await new Promise((resolve) => setTimeout(resolve, 10 * SECOND));
    return answer();
  };

  it('are read at once when a node no longer answers, and tell that it was just resumed', async () => {
    const site = openedBy('operator', { [SLURM_JOBS]: lateAt(() => json({ jobs: [] })) });
    await pass(12 * SECOND);
    site.answers[SLURM_JOBS] = resumed;
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm', { c212: SILENT }));
    await pass(20 * SECOND);
    expect(timesOf(site, SLURM_JOBS)).toEqual([0, 30]);
    expect(hostOf(site.snapshot(), 'c212')).toMatchObject({ slurm: 'resuming', slurmReason: '' });
  });

  it('are not read again while it stays so', async () => {
    const site = openedBy('operator', { [SLURM_JOBS]: lateAt(() => json({ jobs: [] })) });
    await pass(12 * SECOND);
    site.answers[SUMMARIES.slurm] = () => json(summaryNow('slurm', { c212: SILENT }));
    // The summaries of 60 and 90 s still have the node silent: the list keeps its own pace.
    await pass(83 * SECOND);
    expect(timesOf(site, SLURM_JOBS)).toEqual([0, 30, 70]);
  });

  it('are not read again for a node that is drained', async () => {
    const site = openedBy('operator', { [SLURM_JOBS]: lateAt(() => json({ jobs: [] })) });
    await pass(12 * SECOND);
    site.answers[SLURM_JOBS] = () => json({ jobs: [] });
    site.answers[SUMMARIES.slurm] = () =>
      json(
        summaryNow('slurm', {
          c212: { state: 'error', text: 'drained* (not responding): [jdoe] DIMM B2 swap' },
        })
      );
    await pass(30 * SECOND);
    expect(timesOf(site, SLURM_JOBS)).toEqual([0, 40]);
  });
});

describe('a role that changes', () => {
  it("takes the operator's data from a viewer, and gives it back at once", async () => {
    const site = openedBy('operator', {
      [SUPERVISION_HOSTS]: () => json(supervisionList({ c212: { failed: ['check_disk'] } })),
    });
    await pass(2 * SECOND);
    // Under a maintenance, only the list says what fails.
    expect(hostOf(site.snapshot(), 'c212').failed).toEqual(['check_disk']);
    expect(site.snapshot().actions).toHaveLength(2);
    site.become({ user: 'jdoe', role: 'viewer' });
    await pass(2 * SECOND);
    expect(hostOf(site.snapshot(), 'c017')).toMatchObject({
      failed: ['ssh_check_dmesg_errors'],
      slurm: 'drain',
      slurmReason: '',
      partitions: [],
    });
    expect(hostOf(site.snapshot(), 'c212').failed).toEqual([]);
    expect(site.snapshot().actions).toEqual([]);
    site.asked.length = 0;
    await pass(3 * MINUTE);
    for (const url of LISTS) expect(site.asked).not.toContain(url);
    expect(site.asked).toContain(SUMMARIES.slurm);

    site.become({ user: 'jdoe', role: 'operator' });
    await pass(0);
    for (const url of LISTS) expect(site.asked).toContain(url);
    await pass(2 * SECOND);
    expect(hostOf(site.snapshot(), 'c017').slurmReason).not.toBe('');
    site.asked.length = 0;
    site.become({ user: 'jdoe', role: 'admin' });
    await pass(2 * SECOND);
    for (const url of LISTS) expect(site.asked).not.toContain(url);
  });

  it('keeps a read that waits for its turn from going out', async () => {
    const site = openedBy('operator', { [SLURM_HOSTS]: hang });
    await pass(2 * SECOND);
    expect(timesOf(site, SLURM_HOSTS, SLURM_JOBS)).toEqual([0]);
    site.become({ user: 'jdoe', role: 'viewer' });
    await pass(MINUTE);
    expect(timesOf(site, SLURM_HOSTS, SLURM_JOBS)).toEqual([0]);
    expect(site.snapshot().sources.slurm).toMatchObject({ failure: null });
  });

  it('that `/me` tells just before a list is read keeps it from going out', async () => {
    const site = openedBy('operator');
    await pass(2 * SECOND);
    site.login(() => {
      site.become({ user: 'jdoe', role: 'viewer' });
      return Promise.resolve('accepted');
    });
    await pass(30 * SECOND);
    expect(timesOf(site, ...LISTS)).toEqual([0, 0, 0, 0]);
    expect(timesOf(site, SUMMARIES.slurm)).toEqual([0, 30]);
  });
});

describe('the silences, when the role changes', () => {
  // As the relay gives them: no comment and no author to a viewer.
  const given: Record<Role, Answer> = {
    admin: () => json(silences),
    operator: () => json(silences),
    viewer: () => json((silences as AmSilenceV2[]).map(unsignedSilence)),
  };
  const texts = ({ silences }: Snapshot) => silences.map((s) => [s.createdBy, s.comment]);
  const SIGNED = [['jdoe', 'DIMM swap']];
  const UNSIGNED = [[null, null]];

  it.each<[Role, Role, unknown, unknown]>([
    ['operator', 'viewer', SIGNED, UNSIGNED],
    ['viewer', 'operator', UNSIGNED, SIGNED],
  ])('are read again at once, from %s to %s', async (from, to, before, after) => {
    const site = openedBy(from, { [SILENCES]: given[from] });
    await pass(2 * SECOND);
    expect(texts(site.snapshot())).toEqual(before);
    site.answers[SILENCES] = given[to];
    site.become({ user: 'jdoe', role: to });
    await pass(2 * SECOND);
    expect(texts(site.snapshot())).toEqual(after);
    // The alerts are the same for both.
    expect(timesOf(site, SILENCES)).toEqual([0, 2]);
    expect(timesOf(site, ALERTS)).toEqual([0]);
  });

  it('are gone while Alertmanager does not answer', async () => {
    const site = openedBy('operator', { [SILENCES]: given.operator });
    await pass(2 * SECOND);
    site.answers[SILENCES] = down;
    site.become({ user: 'jdoe', role: 'viewer' });
    await pass(MINUTE);
    expect(site.snapshot().silences).toEqual([]);
    expect(site.snapshot().reads.silences).toMatchObject({ asOf: null, failure: { kind: 'down' } });
    site.answers[SILENCES] = given.viewer;
    await pass(30 * SECOND);
    expect(texts(site.snapshot())).toEqual(UNSIGNED);
  });

  it("do not come from an operator's answer that arrives after", async () => {
    const site = openedBy('operator', { [SILENCES]: given.operator });
    await pass(2 * SECOND);
    let arrive = () => {};
    // Whatever becomes of the request: the answer had left.
    site.answers[SILENCES] = () =>
      new Promise((resolve) => {
        arrive = () => resolve(json(silences));
      });
    await pass(10 * SECOND);
    expect(timesOf(site, SILENCES)).toEqual([0, 10]);
    site.answers[SILENCES] = hang;
    site.become({ user: 'jdoe', role: 'viewer' });
    site.snapshots.length = 0;
    arrive();
    await pass(5 * SECOND);
    expect(site.snapshots).not.toEqual([]);
    for (const s of site.snapshots) expect(s.silences).toEqual([]);
  });

  it('stay as they are from operator to admin', async () => {
    const site = openedBy('operator', { [SILENCES]: given.operator });
    await pass(2 * SECOND);
    site.become({ user: 'jdoe', role: 'admin' });
    await pass(2 * SECOND);
    expect(texts(site.snapshot())).toEqual(SIGNED);
    expect(timesOf(site, SILENCES)).toEqual([0]);
  });
});

describe('the notifications of the jobs', () => {
  const job = (id: string): PackJob => ({
    job: id,
    action: 'drain',
    hosts: 'c017',
    by: 'jdoe',
    state: 'success',
    message: 'c017: drain',
    started: START / 1000 - 100,
    ended: START / 1000 - 90,
    results: { c017: { ok: true, detail: 'drain' } },
  });
  const jobs =
    (...ids: string[]): Answer =>
    () =>
      json({ jobs: ids.map(job) });

  it('leave out those over at the first answer of their pack, each on its own', async () => {
    const { answers, snapshot, snapshots } = openedBy('operator', {
      [OPERATION_JOBS]: jobs('a', 'b', 'c'),
      [SLURM_JOBS]: down,
    });
    await pass(31 * SECOND);
    answers[SLURM_JOBS] = jobs('d', 'e');
    await pass(31 * SECOND);
    expect(snapshot().actions).toHaveLength(5);
    for (const s of snapshots) expect(s.notifications).toEqual([]);
    answers[SUMMARIES.operation] = down;
    answers[OPERATION_JOBS] = down;
    answers[SLURM_JOBS] = jobs('f', 'd', 'e');
    await pass(31 * SECOND);
    expect(snapshot().notifications.map((n) => n.job?.id)).toEqual(['f']);
  });
});

describe('the probe scripts of Supervision', () => {
  it('are asked once for the visits of ten minutes, apart from the groups', async () => {
    const site = openedBy('operator', { [PROBE_GROUPS]: absent });
    await pass(SECOND);
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'absent' });
    const first = await site.source.queryProbeScripts();
    expect(first.scripts.map((s) => s.name)).toContain('check_prometheus');
    expect(first.scripts.map((s) => s.name)).not.toContain('ssh_gather');
    await pass(9 * MINUTE);
    expect(await site.source.queryProbeScripts()).toBe(first);
    expect(timesOf(site, PROBE_SCRIPTS)).toHaveLength(1);
  });

  it('of a pack without the route are absent, and not asked again before a minute', async () => {
    const site = openedBy('operator', { [PROBE_SCRIPTS]: absent });
    await pass(SECOND);
    const isAbsent = () =>
      expect(site.source.queryProbeScripts()).rejects.toMatchObject({ kind: 'absent' });
    await isAbsent();
    await isAbsent();
    expect(timesOf(site, PROBE_SCRIPTS)).toHaveLength(1);
    await pass(ABSENT_ONCE_MS);
    await isAbsent();
    expect(timesOf(site, PROBE_SCRIPTS)).toHaveLength(2);
  });

  it('are not for a viewer, nor asked of a pack that is not installed', async () => {
    const viewer = openedBy('viewer');
    const without = openedBy('operator', { [SUMMARIES.supervision]: absent });
    await pass(SECOND);
    await expect(viewer.source.queryProbeScripts()).rejects.toMatchObject({ kind: 'refused' });
    await expect(without.source.queryProbeScripts()).rejects.toMatchObject({ kind: 'absent' });
    for (const { asked } of [viewer, without]) expect(asked).not.toContain(PROBE_SCRIPTS);
  });
});

describe('the groups of Supervision', () => {
  it('are asked once for the visits of ten minutes, those that come together included', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    const [first, second] = await Promise.all([
      site.source.queryProbeGroups(),
      site.source.queryProbeGroups(),
    ]);
    expect(first.map((g) => g.name)).toContain('fn_gpu');
    expect(second).toBe(first);
    await pass(9 * MINUTE);
    expect(await site.source.queryProbeGroups()).toBe(first);
    expect(timesOf(site, PROBE_GROUPS)).toEqual([1]);
    await pass(MINUTE);
    await site.source.queryProbeGroups();
    expect(timesOf(site, PROBE_GROUPS)).toHaveLength(2);
  });

  /** Asks for the groups, which are not there, `after` this time. `sent` is how many requests left. */
  async function expectAbsent(site: Site, after: number, sent: number) {
    await pass(after);
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'absent' });
    expect(timesOf(site, PROBE_GROUPS)).toHaveLength(sent);
  }

  it('of a pack without the route are asked again a minute later, then every hour', async () => {
    const site = openedBy('operator', { [PROBE_GROUPS]: absent });
    await expectAbsent(site, SECOND, 1);
    await expectAbsent(site, ABSENT_ONCE_MS - SECOND, 1);
    await expectAbsent(site, SECOND, 2);
    await expectAbsent(site, ABSENT_MS - SECOND, 2);
    await expectAbsent(site, SECOND, 3);
    await expectAbsent(site, ABSENT_MS - SECOND, 3);
    expect(site.snapshot().sources.supervision.failure).toBeNull();
  });

  it('come back a minute after a 404 of Apache that reloads, and a later one is a first', async () => {
    const site = openedBy('operator', { [PROBE_GROUPS]: absent });
    await expectAbsent(site, SECOND, 1);
    const { [PROBE_GROUPS]: reloading } = site.answers;
    site.answers[PROBE_GROUPS] = () => json({ groups: [] });
    await pass(ABSENT_ONCE_MS);
    await expect(site.source.queryProbeGroups()).resolves.toEqual([]);
    site.answers[PROBE_GROUPS] = reloading!;
    await expectAbsent(site, 10 * MINUTE, 3);
    await expectAbsent(site, ABSENT_ONCE_MS, 4);
  });

  it('count two 404 in a row only', async () => {
    const site = openedBy('operator', { [PROBE_GROUPS]: absent });
    await expectAbsent(site, SECOND, 1);
    site.answers[PROBE_GROUPS] = down;
    await pass(ABSENT_ONCE_MS);
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'down' });
    site.answers[PROBE_GROUPS] = absent;
    await expectAbsent(site, 0, 3);
    await expectAbsent(site, ABSENT_ONCE_MS, 4);
  });

  it('are asked again at once after another failure', async () => {
    const site = openedBy('operator', { [PROBE_GROUPS]: down });
    await pass(SECOND);
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'down' });
    site.answers[PROBE_GROUPS] = () => json({ groups: [] });
    await expect(site.source.queryProbeGroups()).resolves.toEqual([]);
  });

  it('are not asked when the pack is not installed', async () => {
    const site = openedBy('operator', { [SUMMARIES.supervision]: absent });
    await pass(SECOND);
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'absent' });
    expect(site.asked).not.toContain(PROBE_GROUPS);
  });

  it('are not for a viewer, who sends nothing', async () => {
    const site = openedBy('operator');
    await pass(SECOND);
    await site.source.queryProbeGroups();
    site.become({ user: 'jdoe', role: 'viewer' });
    await expect(site.source.queryProbeGroups()).rejects.toMatchObject({ kind: 'refused' });
    expect(timesOf(site, PROBE_GROUPS)).toEqual([1]);
  });

  it('are asked anew for an operator who was a viewer while they waited on /me', async () => {
    const site = openedBy('operator');
    // The last answer of /me is too old by then.
    await pass(10 * SECOND);
    let release = () => {};
    site.login(() => new Promise((resolve) => (release = () => resolve('accepted'))));
    const first = expect(site.source.queryProbeGroups()).rejects.toMatchObject({
      kind: 'refused',
    });
    await pass(0);
    site.become({ user: 'jdoe', role: 'viewer' });
    site.become({ user: 'jdoe', role: 'operator' });
    const second = site.source.queryProbeGroups();
    site.login(() => Promise.resolve('accepted'));
    release();
    await first;
    expect((await second).map((g) => g.name)).toContain('fn_gpu');
  });

  it('are not asked for a new viewer though they waited for their turn', async () => {
    const site = openedBy('operator', { [SUPERVISION_HOSTS]: hang });
    await pass(SECOND);
    const asked = expect(site.source.queryProbeGroups()).rejects.toMatchObject({
      kind: 'refused',
    });
    await pass(SECOND);
    site.become({ user: 'jdoe', role: 'viewer' });
    await asked;
    await pass(MINUTE);
    expect(site.asked).not.toContain(PROBE_GROUPS);
  });
});

describe('createPacks', () => {
  const check = (body: unknown): body is string => typeof body === 'string';

  function setup() {
    const json = vi.fn((_name: string, _url: string) =>
      Promise.reject(
        new ReadError('down', REFUSED, { waitMs: REFUSED_WAIT_MS, refusedLogin: true })
      )
    );
    const packs = createPacks({ http: { json } as unknown as Http, clock: browserClock });
    const read = (url: string, first = true) =>
      packs('slurm', { first })
        .json('Slurm', url, check, new AbortController().signal)
        .catch((error: unknown) => error);
    return { json, read };
  }

  it('gives the next reads of a server left alone what is left of its wait', async () => {
    const { json, read } = setup();
    await read('a');
    await pass(REFUSED_WAIT_MS - MINUTE);
    expect(await read('b')).toMatchObject({
      kind: 'down',
      message: REFUSED,
      waitMs: MINUTE,
      refusedLogin: true,
    });
    // The lists come back after the summary.
    expect(await read('b', false)).toMatchObject({ waitMs: MINUTE + LISTS_AFTER_MS });
    expect(json).toHaveBeenCalledTimes(1);
    await pass(MINUTE);
    await read('c');
    expect(json.mock.calls.map(([, url]) => url)).toEqual(['a', 'c']);
  });

  it('says of the reads it does not send whether BBUI was the one to fail', async () => {
    const { json, read } = setup();
    const options = { waitMs: HUNG_WAIT_MS, late: true, ofBbui: true };
    json.mockImplementation(() => Promise.reject(new ReadError('down', 'Too long', options)));
    await read('a');
    expect(await read('b')).toMatchObject({ unasked: true, ofBbui: true });
  });

  it('sends the summary before the lists that wait, whatever came first', async () => {
    const sent: string[] = [];
    const ends: (() => void)[] = [];
    const json = (_name: string, url: string) => {
      sent.push(url);
      return new Promise((resolve) => ends.push(() => resolve(url)));
    };
    const packs = createPacks({ http: { json } as unknown as Http, clock: browserClock });
    const { signal } = new AbortController();
    const ask = (url: string, first = false) =>
      void packs('slurm', { first }).json('Slurm', url, check, signal);
    ask('hosts');
    ask('jobs');
    ask('summary', true);
    await pass(0);
    for (let i = 0; i < 2; i++) {
      ends[i]!();
      await pass(0);
    }
    expect(sent).toEqual(['hosts', 'summary', 'jobs']);
  });

  it('leaves a server alone no longer for a clock that goes back an hour', async () => {
    const { json, read } = setup();
    await read('a');
    vi.setSystemTime(START - 60 * MINUTE);
    expect(await read('b')).toMatchObject({ waitMs: REFUSED_WAIT_MS });
    await pass(REFUSED_WAIT_MS);
    await read('c');
    expect(json).toHaveBeenCalledTimes(2);
  });

  describe('with a route that hangs', () => {
    const HUNG = 'Slurm took more than 35 seconds.';
    type Outcome = 'answers' | 'given up' | FailureKind | 'hangs' | '401';
    const failures: Record<Exclude<Outcome, 'answers' | 'given up'>, () => ReadError> = {
      hangs: () => new ReadError('down', HUNG, { waitMs: HUNG_WAIT_MS }),
      '401': () => new ReadError('down', REFUSED, { waitMs: REFUSED_WAIT_MS, refusedLogin: true }),
      down: () => new ReadError('down', 'no'),
      unreadable: () => new ReadError('unreadable', 'no'),
      absent: () => new ReadError('absent', 'no'),
      refused: () => new ReadError('refused', 'no'),
      rejected: () => new ReadError('rejected', 'no'),
    };

    /** Three routes of Slurm: each call says how it ends, if it is sent, and gives its failure. */
    function slurm() {
      const sent: string[] = [];
      let outcome: Outcome = 'answers';
      const json = (_name: string, url: string, _check: unknown, signal: AbortSignal) => {
        sent.push(url);
        if (outcome === 'given up') {
          return new Promise((_, reject) => {
            signal.addEventListener('abort', () => reject(signal.reason as Error));
          });
        }
        return outcome === 'answers' ? Promise.resolve(url) : Promise.reject(failures[outcome]());
      };
      const packs = createPacks({ http: { json } as unknown as Http, clock: browserClock });
      /** The routes of one `Http`. */
      const family = (urls: string[], first = false) => {
        const http = packs('slurm', { first });
        return urls.map((url) => (next: Outcome) => {
          outcome = next;
          const caller = new AbortController();
          const failure = http.json('Slurm', url, check, caller.signal).then(
            () => null,
            (error: unknown) => error as ReadError
          );
          // As the source does when an operator becomes a viewer.
          if (next === 'given up') {
            void pass(0).then(() => caller.abort(new ReadError('refused', 'Not for viewers.')));
          }
          return failure;
        });
      };
      const [summary] = family(['summary'], true);
      const [hosts] = family(['hosts']);
      const [jobs] = family(['jobs']);
      const [c017, c018] = family(['hosts/c017', 'hosts/c018']);
      return { sent, summary: summary!, hosts: hosts!, jobs: jobs!, c017: c017!, c018: c018! };
    }

    /** The hosts hang, the wait ends, the summary ends as told, and the hosts hang again. */
    async function hungTwice(between: Outcome = 'answers') {
      const site = slurm();
      await site.hosts('hangs');
      await pass(HUNG_WAIT_MS);
      await site.summary(between);
      const failure = await site.hosts('hangs');
      site.sent.length = 0;
      return { ...site, failure };
    }

    it('leaves the server alone the first time, and brings that route back last', async () => {
      const { sent, summary, hosts, jobs } = slurm();
      const all = { kind: 'down', message: HUNG };
      const last = HUNG_WAIT_MS + 2 * LISTS_AFTER_MS;
      expect(await hosts('hangs')).toMatchObject({ ...all, waitMs: last, unasked: false });
      expect(await summary('answers')).toMatchObject({
        ...all,
        waitMs: HUNG_WAIT_MS,
        unasked: true,
      });
      expect(await jobs('answers')).toMatchObject({
        ...all,
        waitMs: HUNG_WAIT_MS + LISTS_AFTER_MS,
        unasked: true,
      });
      expect(sent).toEqual(['hosts']);
    });

    it('leaves that route alone, for its two minutes, once the server answered another', async () => {
      const { sent, summary, hosts, jobs, failure } = await hungTwice();
      const alone = { kind: 'down', message: HUNG, unasked: false };
      expect(failure).toMatchObject({ ...alone, waitMs: HUNG_WAIT_MS });
      expect(await summary('answers')).toBeNull();
      expect(await jobs('answers')).toBeNull();
      await pass(HUNG_WAIT_MS - SECOND);
      expect(await hosts('answers')).toMatchObject({ ...alone, waitMs: SECOND });
      expect(sent).toEqual(['summary', 'jobs']);
      await pass(SECOND);
      // Asked again, and alone again for as long as it hangs.
      expect(await hosts('hangs')).toMatchObject({ ...alone, waitMs: HUNG_WAIT_MS });
      expect(await jobs('answers')).toBeNull();
      expect(sent).toEqual(['summary', 'jobs', 'hosts', 'jobs']);
    });

    it.each<[Outcome, boolean]>([
      ['refused', true],
      ['absent', true],
      ['unreadable', true],
      ['down', false],
    ])('takes a summary that is %s for an answer of the server: %s', async (between, answer) => {
      const { jobs } = await hungTwice(between);
      expect((await jobs('answers')) === null).toBe(answer);
    });

    it('leaves the server alone again when nothing has answered since the last hang', async () => {
      const { hosts, jobs, sent } = await hungTwice();
      await pass(HUNG_WAIT_MS);
      await hosts('hangs');
      expect(await jobs('answers')).toMatchObject({ message: HUNG, unasked: true });
      expect(sent).toEqual(['hosts']);
    });

    it.each<Outcome>(['answers', 'refused', 'absent', 'unreadable'])(
      'forgets it once the route ends with "%s": its next hang is a first one',
      async (end) => {
        const { summary, hosts, jobs } = await hungTwice();
        await pass(HUNG_WAIT_MS);
        await hosts(end);
        await summary('answers');
        await hosts('hangs');
        expect(await jobs('answers')).toMatchObject({ message: HUNG, unasked: true });
      }
    );

    it('does not forget it for a read that its caller gave up', async () => {
      const { hosts, jobs } = await hungTwice();
      await pass(HUNG_WAIT_MS);
      expect(await hosts('given up')).toMatchObject({ kind: 'refused' });
      await jobs('answers');
      await hosts('hangs');
      expect(await jobs('answers')).toBeNull();
    });

    it('does not take a read that its caller gave up for an answer of the server', async () => {
      const { hosts, jobs } = await hungTwice();
      await pass(HUNG_WAIT_MS);
      await jobs('given up');
      await hosts('hangs');
      expect(await jobs('answers')).toMatchObject({ message: HUNG, unasked: true });
    });

    it('does not forget the hang of one host when another of the same `Http` answers', async () => {
      const { c017, c018, jobs, sent } = slurm();
      await c017('hangs');
      await pass(HUNG_WAIT_MS);
      expect(await c018('answers')).toBeNull();
      expect(await c017('hangs')).toMatchObject({ waitMs: HUNG_WAIT_MS, unasked: false });
      // The family waits, and the server goes on.
      expect(await c018('answers')).toMatchObject({ message: HUNG, unasked: true });
      expect(await jobs('answers')).toBeNull();
      expect(sent).toEqual(['hosts/c017', 'hosts/c018', 'hosts/c017', 'jobs']);
      await pass(HUNG_WAIT_MS);
      // Another host hangs too: the answer of one does not clear the other.
      await c018('hangs');
      await pass(HUNG_WAIT_MS);
      await c018('answers');
      await c017('hangs');
      expect(await jobs('answers')).toBeNull();
      await pass(HUNG_WAIT_MS);
      await c017('answers');
      await c017('hangs');
      expect(await jobs('answers')).toMatchObject({ message: HUNG, unasked: true });
    });

    it('leaves the server alone for ten minutes when that route refuses the login', async () => {
      const { summary, hosts, jobs, sent } = await hungTwice();
      await summary('answers');
      await pass(HUNG_WAIT_MS);
      await hosts('401');
      await pass(REFUSED_WAIT_MS - SECOND);
      for (const read of [summary, jobs]) {
        expect(await read('answers')).toMatchObject({ message: REFUSED, refusedLogin: true });
      }
      expect(sent).toEqual(['summary', 'hosts']);
    });

    it('leaves the route alone no longer for a clock that goes back an hour', async () => {
      const { hosts, sent } = await hungTwice();
      vi.setSystemTime(Date.now() - 60 * MINUTE);
      expect(await hosts('answers')).toMatchObject({ waitMs: HUNG_WAIT_MS });
      await pass(HUNG_WAIT_MS);
      expect(await hosts('answers')).toBeNull();
      // Nor again, for one that goes back once the wait is over.
      vi.setSystemTime(Date.now() - 60 * MINUTE);
      expect(await hosts('answers')).toBeNull();
      expect(sent).toEqual(['hosts', 'hosts']);
    });
  });
});
