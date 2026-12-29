import { describe, expect, it, vi } from 'vitest';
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

/** An alert that fires, with these labels. */
const firing = (labels: Record<string, string>, status: object = alerts[1]!.status) => ({
  ...alerts[1]!,
  labels,
  status,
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
    fault: null as string | null,
    lines: [] as string[],
  };
  const get = vi.fn(async (pack: WorkerPack, _path: string) => site.answers[pack]);
  const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => site.alerts());
  const stop = new AbortController();
  const reads = createReads({
    packs: { get: get as PackClient['get'], fault: () => site.fault },
    alertmanager: 'http://am:9093',
    fetch,
    rules: { ...RULES, ...rules },
    now: () => site.at,
    log: (line) => void site.lines.push(line),
    stop: stop.signal,
  });
  /** The facts on a host after one more round, 30 s later. */
  const next = async (host: string) => {
    const seen = await reads.read();
    site.at += MINUTE / 2;
    return clearFactsOf(seen)(host);
  };
  return { site, get, fetch, reads, next, stop };
}

const CLEAR = { supervision: 'ok', slurm: 'up', alerting: false };

describe('createReads', () => {
  it('asks the federator, the two summaries and the alerts, side by side', async () => {
    const { site, get, fetch, reads } = setup();
    let answer = (_: Response) => {};
    site.alerts = () => new Promise<Response>((resolve) => (answer = resolve));
    const reading = reads.read();
    expect(get.mock.calls).toEqual([
      ['cluster', 'api/hosts'],
      ['supervision', 'api/summary'],
      ['slurm', 'api/summary'],
    ]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['http://am:9093/api/v2/alerts']);
    site.at += 5000;
    answer(Response.json([]));
    expect(await reading).toMatchObject({ startedAt: AT, alerts: true });
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('says what the packs say of each host', async () => {
    const { reads } = setup();
    const facts = clearFactsOf(await reads.read());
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
    const first = await reads.read();
    expect(first.dataAt('c001')).toBe(AT - 40_000);
    expect(first.dataAt('c002')).toBe(AT);
    expect(first.dataAt('io01')).toBe(AT);
    // The answer that Supervision gave before is as old as its round.
    site.at += MINUTE / 2;
    site.answers.supervision = SILENT;
    site.answers.slurm = ok({
      ...slurm,
      hosts: { ...slurm.hosts, c001: { ...c001, as_of: slurm.as_of + 30 } },
    });
    const second = await reads.read();
    expect(second.startedAt).toBe(AT + MINUTE / 2);
    expect(second.dataAt('io01')).toBe(AT);
    expect(second.dataAt('c001')).toBe(AT);
  });

  it('keeps the last answer of a read that fails, until it is stale', async () => {
    const { site, next } = setup();
    expect(await next('c001')).toEqual(CLEAR);
    site.answers = { cluster: SILENT, supervision: SILENT, slurm: SILENT };
    expect(await next('c001')).toEqual(CLEAR);
    // Slurm is read every 30 s: three times that, and the data says nothing.
    site.at = AT + 1.5 * MINUTE;
    expect(await next('c001')).toEqual(CLEAR);
    site.at = AT + 1.5 * MINUTE + 1;
    expect(await next('c001')).toEqual({ ...CLEAR, slurm: 'unknown' });
    expect(await next('io01')).toEqual({ supervision: 'ok', slurm: null, alerting: false });
  });

  it.each<[string, Answer<unknown>]>([
    ['in JSON', { status: 404, body: { error: 'No such page' } }],
    ["of Apache's", NOT_INSTALLED],
  ])('a pack is not installed at its second 404 in a row, %s', async (_, absent) => {
    const { site, next } = setup();
    expect(await next('c001')).toEqual(CLEAR);
    site.answers.slurm = absent;
    expect(await next('c001')).toEqual(CLEAR);
    // Something else in between: the row starts again.
    site.answers.slurm = SILENT;
    await next('c001');
    site.at = AT;
    site.answers.slurm = absent;
    expect(await next('c001')).toEqual(CLEAR);
    expect(await next('c001')).toEqual({ ...CLEAR, slurm: null });
    // It was there after all: what it said before counts no more.
    site.answers.slurm = SILENT;
    expect(await next('c001')).toEqual({ ...CLEAR, slurm: 'unknown' });
  });

  it('a site without Supervision has none for its hosts', async () => {
    const { site, reads, next } = setup();
    site.answers.supervision = NOT_INSTALLED;
    // One 404 says nothing yet.
    expect(await next('c001')).toEqual({ ...CLEAR, supervision: 'unknown' });
    expect(await next('c001')).toEqual({ ...CLEAR, supervision: null });
    expect((await reads.read()).dataAt('c001')).toBe(AT);
    expect(reads.errors().get('supervision')).toBeUndefined();
  });

  it('a Slurm that never answered, or that lists no node yet, may have any host', async () => {
    const { site, next } = setup();
    site.answers.slurm = SILENT;
    expect(await next('io01')).toEqual({ supervision: 'ok', slurm: 'unknown', alerting: false });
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
  });

  it.each([
    ['fails', () => Promise.reject(Object.assign(new Error('no'), { code: 'ECONNREFUSED' }))],
    ['refuses', () => Response.json({ message: 'no' }, { status: 503 })],
    ['gives a page', () => new Response('<html>')],
    ['gives no list', () => Response.json({ alerts: [] })],
  ])('says when Alertmanager %s', async (_, answer) => {
    const { site, reads } = setup();
    site.alerts = answer;
    expect((await reads.read()).alerts).toBe(false);
    expect(reads.errors().get('alertmanager')).toBe(1);
    site.alerts = () => Response.json([]);
    expect((await reads.read()).alerts).toBe(true);
    expect(reads.errors().get('alertmanager')).toBe(1);
  });

  it.each([
    ['cluster', { hosts: 'none' }],
    ['supervision', {}],
    ['slurm', { ...slurm, hosts: { c001: null } }],
    ['slurm', { ...slurm, refresh: undefined }],
  ] as const)('an answer of %s that makes no sense is a failure', async (pack, body) => {
    const { site, reads, next } = setup();
    expect(await next('c001')).toEqual(CLEAR);
    site.answers[pack] = ok(body);
    expect(await next('c001')).toEqual(CLEAR);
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
});
