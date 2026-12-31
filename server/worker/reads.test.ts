import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { DEFAULT_ALERTS, DEFAULT_HOST_RULES, type SiteRules } from '../../src/data/alertRules';
import alerts from '../../src/data/fixtures/am-alerts.json';
import slurm from '../../src/data/fixtures/summary-slurm.json';
import supervision from '../../src/data/fixtures/summary-supervision.json';
import { parseMatchers } from '../../src/data/matchers';
import type { Answer, PackClient, WorkerPack } from './packs';
import { clearFactsOf, createReads } from './reads';

const MINUTE = 60_000;
/** When the packs of the fixtures wrote their answers. */
const AT = slurm.as_of * 1000;
const RULES: SiteRules = { ...DEFAULT_HOST_RULES, ...DEFAULT_ALERTS };

const NAMES = ['c001', 'c002', 'c003', 'io01', 'svc4', 'c129'];
const HOSTS = { hosts: NAMES.map((host) => ({ host, group: 'compute' })) };
const ok = (body: unknown): Answer<unknown> => ({ status: 200, body });
const SILENT: Answer<unknown> = {
  silent: 'the packs do not answer: ECONNREFUSED: check BBUI_PACKS_URL',
};
const NOT_INSTALLED: Answer<unknown> = { ...SILENT, notFound: true };

/** The summary of Supervision, which probed each host these seconds before `AT`: 0 when not said. */
const probedAgo = (ages: Record<string, number> = {}) =>
  ok({
    ...supervision,
    hosts: Object.fromEntries(
      Object.entries(supervision.hosts).map(([host, said]) => [
        host,
        { ...said, as_of: slurm.as_of - (ages[host] ?? 0) },
      ])
    ),
  });

/** An alert that fires, with these labels. */
const firing = (labels: Record<string, string>, status: object = alerts[1]!.status) => ({
  ...alerts[1]!,
  labels,
  status,
});

/** An answer of Prometheus with these alerts. */
const promAnswer = (list: unknown) => Response.json({ status: 'success', data: { alerts: list } });
/** One of its alerts. */
const inProm = (state: 'pending' | 'firing', labels: Record<string, string>) => ({
  labels,
  annotations: {},
  state,
  activeAt: '2026-12-11T06:30:00Z',
  value: '1',
});

function setup(rules: Partial<SiteRules> = {}) {
  const site = {
    at: AT,
    answers: {
      cluster: ok(HOSTS),
      supervision: ok({ ...supervision, refresh: 60_000 }),
      slurm: ok(slurm),
    } as Record<WorkerPack, Answer<unknown>>,
    alerts: () => Response.json([]) as Response | Promise<Response>,
    prometheus: () => promAnswer([]) as Response | Promise<Response>,
    fault: null as string | null,
    lines: [] as string[],
  };
  const get = vi.fn(async (pack: WorkerPack, _path: string) => site.answers[pack]);
  const fetch = vi.fn(async (url: string | URL | Request, _init?: RequestInit) =>
    String(url).startsWith('http://prom') ? site.prometheus() : site.alerts()
  );
  const stop = new AbortController();
  const reads = createReads({
    packs: {
      get: get as PackClient['get'],
      send: async () => ({ silent: 'no write here' }),
      fault: () => (site.fault === null ? null : { why: site.fault, since: 0 }),
    },
    alertmanager: 'http://am:9093',
    prometheus: 'http://prom:9090',
    fetch,
    rules: { ...RULES, ...rules },
    now: () => site.at,
    log: (line) => void site.lines.push(line),
    stop: stop.signal,
  });
  /** The facts on a host after one more round, 30 s later; null for a round that does not count. */
  const next = async (host: string) => {
    const seen = await reads.read();
    site.at += MINUTE / 2;
    return seen && clearFactsOf(seen)(host);
  };
  return { site, get, fetch, reads, next, stop };
}

const CLEAR = { supervision: 'ok', slurm: 'up', alerting: false };

describe('createReads', () => {
  it('asks the packs, Alertmanager and Prometheus, side by side', async () => {
    const { site, get, fetch, reads } = setup();
    let answer = (_: Response) => {};
    site.alerts = () => new Promise<Response>((resolve) => (answer = resolve));
    const reading = reads.read();
    expect(get.mock.calls).toEqual([
      ['cluster', 'api/hosts'],
      ['supervision', 'api/summary'],
      ['slurm', 'api/summary'],
    ]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      'http://am:9093/api/v2/alerts',
      'http://prom:9090/api/v1/alerts',
    ]);
    site.at += 5000;
    answer(Response.json([]));
    expect(await reading).toMatchObject({ startedAt: AT });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('says what the packs say of each host', async () => {
    const { reads } = setup();
    const facts = clearFactsOf((await reads.read())!);
    expect(NAMES.map(facts)).toEqual([
      CLEAR,
      { supervision: 'error', slurm: 'out', alerting: false },
      { supervision: 'maintenance', slurm: 'out', alerting: false },
      { supervision: 'ok', slurm: null, alerting: false },
      // Supervision answers, and has not heard of them.
      { supervision: 'unknown', slurm: null, alerting: false },
      { supervision: 'unknown', slurm: null, alerting: false },
    ]);
    expect(facts('c999')).toBeNull();
  });

  it.each([
    ['idle', 'up'],
    ['mixed', 'up'],
    ['allocated', 'up'],
    ['idle* (not responding)', 'out'],
    ['draining: [jdoe] DIMM', 'out'],
    ['drained: [jdoe] DIMM', 'out'],
    ['down', 'out'],
    ['reserved', 'up'],
  ])('a node that Slurm calls "%s" is %s', async (text, state) => {
    const { site, next } = setup();
    const c001 = { ...slurm.hosts.c001, text };
    site.answers.slurm = ok({ ...slurm, hosts: { ...slurm.hosts, c001 } });
    expect(await next('c001')).toEqual({ ...CLEAR, slurm: state });
  });

  it('dates a node with its own line of the summary, another host with the round', async () => {
    const { site, reads } = setup();
    const c001 = { ...slurm.hosts.c001, as_of: slurm.as_of - 40 };
    site.answers.slurm = ok({ ...slurm, hosts: { ...slurm.hosts, c001 } });
    site.answers.supervision = probedAgo();
    const seen = (await reads.read())!;
    expect(seen.dataAt('c001')).toBe(AT - 40_000);
    expect(seen.dataAt('c002')).toBe(AT);
    expect(seen.dataAt('io01')).toBe(AT);
  });

  it('dates a node with the last probe of Supervision when it is the older, in Slurm or not', async () => {
    const { site, reads } = setup();
    site.answers.supervision = probedAgo({ c001: 1200, io01: 600 });
    const seen = (await reads.read())!;
    expect(seen.dataAt('c001')).toBe(AT - 1_200_000);
    expect(seen.dataAt('io01')).toBe(AT - 600_000);
    expect(seen.dataAt('c002')).toBe(AT);
  });

  it('a pack that answers with old data says nothing of its nodes', async () => {
    const { site, next } = setup();
    // The pack reads Slurm every 30 s: three times that, and no more.
    site.at = AT + 1.5 * MINUTE;
    expect(await next('c001')).toEqual(CLEAR);
    site.at = AT + 1.5 * MINUTE + 1;
    expect(await next('c001')).toEqual({ ...CLEAR, slurm: 'unknown' });
    expect(await next('io01')).toEqual({ supervision: 'ok', slurm: null, alerting: false });
  });

  const NOT_FOUND: [string, Answer<unknown>][] = [
    ['in JSON', { status: 404, body: { error: 'No such page' } }],
    ["of Apache's", NOT_INSTALLED],
  ];

  it.each(NOT_FOUND)(
    'a pack that never answered is not installed at its second 404 in a row, %s',
    async (_, absent) => {
      const { site, reads, next } = setup();
      site.answers.slurm = absent;
      // Apache may give a lone one while it reloads.
      expect(await next('c001')).toBeNull();
      expect(site.lines).toEqual([]);
      // Something else in between: the row starts again.
      site.answers.slurm = SILENT;
      expect(await next('c001')).toBeNull();
      site.answers.slurm = absent;
      expect(await next('c001')).toBeNull();
      // No answer yet, so nothing says that it is over.
      expect(site.lines).toEqual([`the worker cannot read slurm: ${SILENT.silent}`]);
      expect(await next('c001')).toEqual({ ...CLEAR, slurm: null });
      expect(await next('c001')).toEqual({ ...CLEAR, slurm: null });
      expect(site.lines.slice(1)).toEqual([
        'the worker takes slurm as not installed: it answers 404',
      ]);
      expect([...reads.errors()]).toEqual([['slurm', 1]]);
      // It was there after all.
      site.answers.slurm = SILENT;
      expect(await next('c001')).toBeNull();
      site.answers.slurm = ok(slurm);
      site.at = AT;
      expect(await next('c001')).toEqual(CLEAR);
    }
  );

  it.each(
    (['supervision', 'slurm'] as const).flatMap((pack) =>
      NOT_FOUND.map(([how, absent]) => [pack, how, absent] as const)
    )
  )('%s answered once: its 404s are failures, %s', async (pack, _, absent) => {
    const { site, reads, next } = setup();
    expect(await next('c001')).toEqual(CLEAR);
    site.answers[pack] = absent;
    for (let round = 0; round < 4; round++) expect(await next('c001')).toBeNull();
    expect([...reads.errors()]).toEqual([[pack, 4]]);
    expect(site.lines).toEqual([expect.stringContaining(`the worker cannot read ${pack}: `)]);
  });

  it('a 502, then a lone 404: the pack does not answer again', async () => {
    const { site, reads } = setup();
    await reads.read();
    site.answers.slurm = SILENT;
    await reads.read();
    site.answers.slurm = NOT_INSTALLED;
    await reads.read();
    expect(site.lines).toEqual([`the worker cannot read slurm: ${SILENT.silent}`]);
  });

  it('a site without Supervision has none for its hosts', async () => {
    const { site, reads, next } = setup();
    site.answers.supervision = NOT_INSTALLED;
    // One 404 says nothing yet.
    expect(await next('c001')).toBeNull();
    expect(await next('c001')).toEqual({ ...CLEAR, supervision: null });
    expect((await reads.read())!.dataAt('c001')).toBe(AT);
    expect(reads.errors().get('supervision')).toBeUndefined();
  });

  it('a Slurm that lists no node yet may have any host', async () => {
    const { site, next } = setup();
    site.answers.slurm = ok({ ...slurm, hosts: {} });
    expect(await next('io01')).toEqual({ supervision: 'ok', slurm: 'unknown', alerting: false });
  });

  it.each([
    ['fires', alerts[1]!.status],
    ['is silenced', alerts[0]!.status],
    ['is inhibited', { ...alerts[0]!.status, silencedBy: [], inhibitedBy: ['a4c9e2d17b3f5068'] }],
  ])('an alert that %s holds its host', async (_, status) => {
    const { site, next } = setup();
    site.alerts = () => Response.json([firing({ alertname: 'NodeDown', host: 'c001' }, status)]);
    expect(await next('c001')).toEqual({ ...CLEAR, alerting: true });
    expect(await next('io01')).toMatchObject({ alerting: false });
  });

  it.each(['pending', 'firing'] as const)(
    'an alert that is %s in Prometheus alone holds its host',
    async (state) => {
      const { site, next } = setup();
      site.prometheus = () => promAnswer([inProm(state, { alertname: 'NodeDown', host: 'c001' })]);
      expect(await next('c001')).toEqual({ ...CLEAR, alerting: true });
      expect(await next('io01')).toMatchObject({ alerting: false });
    }
  );

  it('finds the host of an alert, and the alerts to ignore, as config.json says', async () => {
    const ignore = parseMatchers('alertname="Watchdog"');
    const { site, next } = setup({ labels: ['node'], ignore });
    site.alerts = () =>
      Response.json([
        firing({ alertname: 'NodeDown', node: 'c001' }),
        firing({ alertname: 'Watchdog', node: 'io01' }),
      ]);
    expect(await next('c001')).toMatchObject({ alerting: true });
    expect(await next('io01')).toMatchObject({ alerting: false });
    site.alerts = () => Response.json([]);
    site.prometheus = () =>
      promAnswer([
        inProm('pending', { alertname: 'NodeDown', node: 'c001' }),
        inProm('firing', { alertname: 'Watchdog', node: 'io01' }),
      ]);
    expect(await next('c001')).toMatchObject({ alerting: true });
    expect(await next('io01')).toMatchObject({ alerting: false });
  });

  const FAILURES: [string, () => Response | Promise<Response>][] = [
    ['fails', () => Promise.reject(Object.assign(new Error('no'), { code: 'ECONNREFUSED' }))],
    ['refuses', () => Response.json({ message: 'no' }, { status: 503 })],
    ['gives a page', () => new Response('<html>')],
    ['gives null', () => Response.json(null)],
    ['gives no list', () => Response.json({ alerts: [] })],
  ];

  it.each<[string, () => Response | Promise<Response>]>([
    ...FAILURES,
    ['gives an alert with no labels', () => Response.json([{ ...alerts[1], labels: undefined }])],
    ['gives an alert with no status', () => Response.json([{ ...alerts[1], status: undefined }])],
  ])('a round does not count when Alertmanager %s', async (_, answer) => {
    const { site, reads } = setup();
    site.alerts = answer;
    expect(await reads.read()).toBeNull();
    expect([...reads.errors()]).toEqual([['alertmanager', 1]]);
    site.alerts = () => Response.json([]);
    expect(await reads.read()).not.toBeNull();
    expect([...reads.errors()]).toEqual([['alertmanager', 1]]);
  });

  it.each<[string, () => Response | Promise<Response>]>([
    ...FAILURES,
    // As Thanos does, whose querier has no rule of its own.
    ['gives null for its list', () => promAnswer(null)],
    ['gives an alert with no labels', () => promAnswer([{ state: 'firing', annotations: {} }])],
  ])('nor when Prometheus %s', async (_, answer) => {
    const { site, reads } = setup();
    site.prometheus = answer;
    expect(await reads.read()).toBeNull();
    expect([...reads.errors()]).toEqual([['prometheus', 1]]);
    site.prometheus = () => promAnswer([]);
    expect(await reads.read()).not.toBeNull();
  });

  it.each([
    ['cluster', { hosts: 'none' }],
    ['supervision', {}],
    ['slurm', { ...slurm, hosts: { c001: null } }],
    ['slurm', { ...slurm, refresh: undefined }],
  ] as const)('nor on an answer of %s that makes no sense', async (pack, body) => {
    const { site, reads, next } = setup();
    expect(await next('c001')).toEqual(CLEAR);
    site.answers[pack] = ok(body);
    expect(await next('c001')).toBeNull();
    expect([...reads.errors()]).toEqual([[pack, 1]]);
  });

  it('logs when a read starts to fail and when it answers again, not at each round', async () => {
    const { site, reads } = setup();
    site.answers.slurm = SILENT;
    site.alerts = () => Response.json({}, { status: 503 });
    await reads.read();
    await reads.read();
    expect(site.lines).toEqual([
      `the worker cannot read slurm: ${SILENT.silent}`,
      'the worker cannot read alertmanager: it answered 503',
    ]);
    expect([...reads.errors()]).toEqual([
      ['slurm', 2],
      ['alertmanager', 2],
    ]);
    site.answers.slurm = ok(slurm);
    site.alerts = () => Response.json([]);
    await reads.read();
    expect(site.lines.slice(2)).toEqual([
      'the worker reads slurm again',
      'the worker reads alertmanager again',
    ]);
  });

  it('leaves the lines about the account to the client of the packs', async () => {
    const { site, reads } = setup();
    site.fault = 'The packs refused the login of bbui.';
    const refused = { silent: site.fault };
    site.answers = { cluster: refused, supervision: refused, slurm: refused };
    await reads.read();
    expect(site.lines).toEqual([]);
    expect(reads.errors().get('cluster')).toBe(1);
  });

  it.each(['alertmanager', 'prometheus'] as const)(
    'gives %s 10 seconds, and does not wait for it any longer',
    async (tool) => {
      const { site, reads, next, fetch } = setup();
      const time = new AbortController();
      const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(time.signal);
      onTestFinished(() => timeout.mockRestore());
      const asked = tool === 'prometheus' ? 'http://prom' : 'http://am';
      site[tool === 'prometheus' ? 'prometheus' : 'alerts'] = () =>
        new Promise((_, reject) => {
          const [, init] = fetch.mock.calls.find(([url]) => String(url).startsWith(asked))!;
          init!.signal!.addEventListener('abort', () => reject(init!.signal!.reason as Error));
          time.abort(new DOMException('late', 'TimeoutError'));
        });
      expect(await next('c001')).toBeNull();
      expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
      expect(site.lines).toEqual([`the worker cannot read ${tool}: no answer in 10 seconds`]);
      expect([...reads.errors()]).toEqual([[tool, 1]]);
    }
  );

  it('says nothing when the server stops', async () => {
    const { site, reads, stop } = setup();
    site.alerts = () => {
      stop.abort();
      return Promise.reject(new Error('aborted'));
    };
    site.answers.slurm = { silent: 'the worker stops' };
    await reads.read();
    expect(site.lines).toEqual([]);
    expect([...reads.errors()]).toEqual([]);
  });

  it('the 404s of the federator are failures, though it never answered', async () => {
    const { site, reads, next } = setup();
    site.answers.cluster = NOT_INSTALLED;
    for (let round = 0; round < 3; round++) expect(await next('c001')).toBeNull();
    expect([...reads.errors()]).toEqual([['cluster', 3]]);
    expect(site.lines).toEqual([expect.stringContaining('the worker cannot read cluster: ')]);
  });

  it('a pack taken as not installed that then fails has its line', async () => {
    const { site, reads } = setup();
    site.answers.slurm = NOT_INSTALLED;
    await reads.read();
    await reads.read();
    site.answers.slurm = SILENT;
    await reads.read();
    expect(site.lines.slice(1)).toEqual([`the worker cannot read slurm: ${SILENT.silent}`]);
  });

  it('an alert of Prometheus is on the host that the inventory knows by this name', async () => {
    const { site, next } = setup();
    const hosts = [...HOSTS.hosts, { host: 'c001-bmc', group: 'compute' }];
    site.answers.cluster = ok({ hosts });
    site.prometheus = () =>
      promAnswer([inProm('firing', { alertname: 'NodeDown', instance: 'c001-bmc:9100' })]);
    expect(await next('c001')).toMatchObject({ alerting: false });
    expect(await next('c001-bmc')).toMatchObject({ alerting: true });
  });

  it('follows no redirect of the tools', async () => {
    const { reads, fetch } = setup();
    await reads.read();
    expect(fetch.mock.calls.map(([, init]) => init?.redirect)).toEqual(['manual', 'manual']);
  });

  it.each([
    ['another pack', { pack: 'slurm' }],
    ['another version of the contract', { contract: 2 }],
  ])('the summary of %s is a failure', async (_, other) => {
    const { site, reads, next } = setup();
    site.answers.supervision = ok({ ...supervision, refresh: 60_000, ...other });
    expect(await next('c001')).toBeNull();
    expect([...reads.errors()]).toEqual([['supervision', 1]]);
    expect(site.lines).toEqual(['the worker cannot read supervision: the answer makes no sense']);
  });

  it('a Slurm pack that cannot read Slurm is a failure, then answers 404s as one that is there', async () => {
    const { site, reads, next } = setup();
    const text = 'Slurm not read: sinfo failed: Unable to contact slurm controller';
    site.answers.slurm = ok({ ...slurm, cluster: { state: 'error', text } });
    expect(await next('c001')).toBeNull();
    expect(site.lines).toEqual(['the worker cannot read slurm: the pack does not read Slurm']);
    site.answers.slurm = NOT_INSTALLED;
    for (let round = 0; round < 3; round++) expect(await next('c001')).toBeNull();
    expect([...reads.errors()]).toEqual([['slurm', 4]]);
  });

  it('asks what only an operator may, of each pack that answers, and keeps nothing of it', async () => {
    const { site, get, reads } = setup();
    const first = get.getMockImplementation()!;
    const refused = { silent: 'bbui needs the operator level.' };
    get.mockImplementation(async (pack, path) =>
      path === 'api/summary' || pack === 'cluster' ? first(pack, path) : refused
    );
    // Nothing says yet which packs the site has.
    expect(await reads.read()).not.toBeNull();
    expect(get).toHaveBeenCalledTimes(3);
    get.mockClear();
    const [known] = Object.keys(supervision.hosts);
    const [node] = Object.keys(slurm.hosts);
    expect(await reads.read()).not.toBeNull();
    expect(get.mock.calls.slice(3)).toEqual([
      ['slurm', `api/jobs?host=${node}`],
      ['supervision', `api/hosts/${known}`],
    ]);
    expect([...reads.errors()]).toEqual([]);
    expect(site.lines).toEqual([]);
  });

  it('asks nothing more of a pack that the site does not have', async () => {
    const { site, get, reads } = setup();
    site.answers.slurm = NOT_INSTALLED;
    for (let round = 0; round < 3; round++) await reads.read();
    expect(get.mock.calls.filter(([pack]) => pack === 'slurm')).toHaveLength(3);
  });

  it('says which packs the site has, once it knows', async () => {
    const { site, reads } = setup();
    const packs = () => [reads.pack('supervision'), reads.pack('slurm')];
    expect(packs()).toEqual(['unknown', 'unknown']);
    site.answers.slurm = NOT_INSTALLED;
    // Whatever the other sources do.
    site.alerts = () => Response.json({}, { status: 503 });
    await reads.read();
    expect(packs()).toEqual(['there', 'unknown']);
    await reads.read();
    expect(packs()).toEqual(['there', 'absent']);
    site.answers.slurm = SILENT;
    await reads.read();
    expect(packs()).toEqual(['there', 'unknown']);
    site.answers.slurm = ok(slurm);
    await reads.read();
    site.answers = { ...site.answers, supervision: NOT_INSTALLED, slurm: SILENT };
    for (let round = 0; round < 3; round++) await reads.read();
    expect(packs()).toEqual(['there', 'there']);
  });

  it('a Slurm pack that cannot read Slurm is there, and has answered', async () => {
    const { site, reads } = setup();
    expect(reads.slurmAnsweredAt()).toBeNull();
    const text = 'Slurm not read: sinfo failed';
    site.answers.slurm = ok({ ...slurm, cluster: { state: 'error', text } });
    await reads.read();
    expect(reads.pack('slurm')).toBe('there');
    expect(reads.slurmAnsweredAt()).toBe(AT);
    site.at += MINUTE;
    site.answers.slurm = NOT_INSTALLED;
    await reads.read();
    expect(reads.slurmAnsweredAt()).toBe(AT);
    site.answers.slurm = ok(slurm);
    await reads.read();
    expect(reads.slurmAnsweredAt()).toBe(AT + MINUTE);
  });
});

/** What the lists of the packs say, beside their summaries. */
const LISTS: Record<string, Answer<unknown>> = {
  'supervision/api/hosts': ok({
    hosts: Object.entries(supervision.hosts).map(([host, { state }]) => ({
      host,
      group: 'compute',
      state,
      latched: host === 'c002',
      maintenance: host === 'c003',
      last_probe: null,
      failed: host === 'c002' ? ['bmc'] : [],
      not_checked: host === 'io01' ? ['ssh'] : [],
    })),
    counts: {},
  }),
  'slurm/api/hosts': ok({
    hosts: Object.entries(slurm.hosts).map(([host, { state }]) => ({
      host,
      state,
      slurm_state: host === 'c003' ? 'drained' : 'mixed',
      reason: host === 'c003' ? '[jdoe] DIMM B2 swap' : '',
      partitions: ['cpu'],
    })),
    counts: {},
    cpus: {},
    jobs: {},
    as_of: slurm.as_of,
    error: null,
    refresh: 30,
  }),
  'slurm/api/jobs': ok({ jobs: [] }),
};

/** `setup`, whose packs have lists too. */
function setupLists(changed: Record<string, Answer<unknown>> = {}) {
  const all = setup();
  const lists = { ...LISTS, ...changed };
  const summaries = all.get.getMockImplementation()!;
  all.get.mockImplementation(
    async (pack, path) => lists[`${pack}/${path}`] ?? summaries(pack, path)
  );
  const asked = () =>
    all.get.mock.calls.map((call) => call.join('/')).filter((path) => path in LISTS);
  return { ...all, lists, asked };
}
const listOf = (path: string) =>
  (LISTS[path] as { body: Record<string, unknown> & { hosts: object[] } }).body;

describe('the lists of a round', () => {
  it('are read when asked for alone, and add to what the summaries say', async () => {
    const { reads, asked } = setupLists();
    const seen = (await reads.read())!;
    expect(asked()).toEqual([]);
    const listed = await seen.withLists();
    expect(asked()).toEqual(['slurm/api/hosts', 'supervision/api/hosts', 'slurm/api/jobs']);
    const hostIn = (of: unknown, name: string) =>
      (of as typeof seen.snapshot).hosts.find((host) => host.name === name);
    expect(hostIn(seen.snapshot, 'c002')).toMatchObject({ latched: false });
    expect(hostIn(listed, 'c002')).toMatchObject({ latched: true });
    expect(hostIn(listed, 'c003')).toMatchObject({ slurmReason: '[jdoe] DIMM B2 swap' });
    expect(hostIn(listed, 'io01')).toMatchObject({ notChecked: ['ssh'] });
  });

  it('keep the summaries of their own round, though another has been read since', async () => {
    const { site, reads } = setupLists();
    const first = (await reads.read())!;
    const hosts = { ...supervision.hosts, c002: supervision.hosts.c001 };
    site.answers.supervision = ok({ ...supervision, refresh: 60_000, hosts });
    const second = (await reads.read())!;
    const stateOf = async ({ withLists }: typeof first) =>
      ((await withLists()) as typeof first.snapshot).hosts.find(({ name }) => name === 'c002')!
        .packs.supervision;
    expect(await stateOf(first)).toBe('error');
    expect(await stateOf(second)).not.toBe('error');
  });

  it('say nothing once Slurm was read again', async () => {
    const later = { ...listOf('slurm/api/hosts'), as_of: slurm.as_of + 30 };
    const { site, reads, asked } = setupLists({ 'slurm/api/hosts': ok(later) });
    expect(await (await reads.read())!.withLists()).toBeNull();
    // The two others would be read for nothing.
    expect(asked()).toEqual(['slurm/api/hosts']);
    site.answers.slurm = ok({ ...slurm, as_of: slurm.as_of + 30 });
    expect(await (await reads.read())!.withLists()).toHaveProperty('hosts');
  });

  it.each<[string, Answer<unknown>, string]>([
    ['supervision/api/hosts', SILENT, 'supervision: the packs do not answer'],
    ['supervision/api/hosts', { status: 403, body: null }, 'supervision: the packs answered 403'],
    ['supervision/api/hosts', ok({}), 'supervision: '],
    ['slurm/api/hosts', { status: 502, body: null }, 'slurm: the packs answered 502'],
    [
      'slurm/api/hosts',
      ok({ ...listOf('slurm/api/hosts'), as_of: null }),
      'slurm: the pack does not read Slurm',
    ],
    [
      'slurm/api/hosts',
      ok({ ...listOf('slurm/api/hosts'), error: 'sinfo failed' }),
      'slurm: the pack does not read Slurm',
    ],
    ['slurm/api/jobs', ok('no jobs'), 'slurm: '],
  ])('%s that says nothing is said, and is no failure of the round', async (path, answer, why) => {
    const { site, reads } = setupLists({ [path]: answer });
    const listed = await (await reads.read())!.withLists();
    expect(listed).toEqual({ silent: expect.stringContaining(why) });
    expect([...reads.errors()]).toEqual([]);
    expect(site.lines).toEqual([]);
  });

  it('are not asked of a pack that the site does without', async () => {
    const { site, reads, asked } = setupLists();
    site.answers.slurm = NOT_INSTALLED;
    await reads.read();
    expect(await (await reads.read())!.withLists()).toHaveProperty('hosts');
    expect(asked()).toEqual(['supervision/api/hosts']);
  });
});

describe('unwell', () => {
  const unwellOf = async (answers: Partial<Record<WorkerPack, Answer<unknown>>> = {}) => {
    const { site, reads } = setup();
    Object.assign(site.answers, answers);
    return (await reads.read())!.unwell;
  };

  it('has a line for each host in error or in maintenance, of each pack', async () => {
    expect((await unwellOf()).split('\n')).toEqual([
      'slurm c002 error down* (not responding): Not responding',
      'slurm c003 maintenance drained: [jdoe] DIMM B2 swap',
      'supervision c002 error failed: bmc',
      'supervision c003 maintenance maintenance',
    ]);
  });

  it('is the same whatever the order of the hosts, and another one with another text', async () => {
    const reversed = Object.fromEntries(Object.entries(slurm.hosts).reverse());
    expect(await unwellOf({ slurm: ok({ ...slurm, hosts: reversed }) })).toBe(await unwellOf());
    const c003 = { ...slurm.hosts.c003, text: 'drained: [jdoe] fan' };
    const changed = ok({ ...slurm, hosts: { ...slurm.hosts, c003 } });
    expect(await unwellOf({ slurm: changed })).not.toBe(await unwellOf());
  });
});
