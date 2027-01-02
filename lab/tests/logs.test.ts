import { beforeAll, describe, expect, it, vi } from 'vitest';
import { LIVE_DEFAULTS, validateConfig, type LogsConfig } from '../../src/config';
import { LOG_LEVELS } from '../../src/data/logLevels';
import { countOf, hostsOfIn, logQueries } from '../../src/data/logql';
import {
  compileLogQuery,
  LOG_QUERY_LIMIT,
  placesOf,
  type LogFilter,
  type Place,
} from '../../src/data/logQuery';
import type { LogLine } from '../../src/data/model';
import { fold } from '../../src/data/nodeset';
import { fromFederator } from '../../src/data/normalize/federator';
import { countsFromLoki, fromLoki } from '../../src/data/normalize/loki';
import { DEFAULT_GROUP_PREFIXES } from '../../src/data/racks';
import type { FederatorHosts, LokiCountResponse, LokiQueryResponse } from '../../src/data/wire';
import { call, control, HTTP, lokiLines, PASSWORDS, resetWorld } from './lab';

// Test 4 of the lab: the site's lines reach Loki through Alloy, as the loki role's rsyslog sends
// them, with the role's labels and the proposed `fn`: a host's kernel line, a pack's AUDIT line from
// mg1, and a line outside ASCII, whole (Review Focus 1). Labels are read as a subset: Loki 3 adds
// `service_name`, a copy of `app`. Every line ends with the line feed of the role's template.

// Loki holds a line within seconds of the site writing it.
const WAIT = { timeout: 30_000, interval: 1_000 };

let t0 = 0;

beforeAll(async () => {
  await resetWorld();
  t0 = Date.now();
});

async function write(path: string, json: unknown): Promise<void> {
  const res = await control(path, json);
  expect(res.status, `${path}: ${await res.clone().text()}`).toBe(200);
}

describe('the lines in Loki', () => {
  it('hold the Xid of the GPU scenario, from the kernel of g042', async () => {
    await write('scenario', { id: 'gpu' });
    await write('scenario/next', {});
    await write('scenario/next', {});

    await expect
      .poll(
        () => lokiLines('{job="syslog", host="g042", app="kernel", fn="fn_gpu"} |= "Xid"', t0),
        WAIT
      )
      .toContainEqual({
        labels: expect.objectContaining({
          job: 'syslog',
          host: 'g042',
          app: 'kernel',
          fn: 'fn_gpu',
          level: 'error',
        }),
        line: 'NVRM: Xid (PCI:0000:c1:00): 79, pid=0, name=, GPU has fallen off the bus.\n',
      });
  });

  it('hold the AUDIT line of a pack write, from mg1', async () => {
    const res = await call(`${HTTP}/webui/supervision/api/hosts/c003/probe`, {
      user: 'jdoe',
      password: PASSWORDS.jdoe,
      method: 'POST',
      json: {},
    });
    expect(res.status).toBe(202);

    await expect
      .poll(
        () =>
          lokiLines(
            '{job="syslog", host="mg1", app="bluebanquise-supervision-api"} |= "hosts=\\"c003\\""',
            t0
          ),
        WAIT
      )
      .toContainEqual({
        labels: expect.objectContaining({
          job: 'syslog',
          host: 'mg1',
          app: 'bluebanquise-supervision-api',
          level: 'informational',
          fn: 'fn_management',
        }),
        line: expect.stringMatching(/ user="jdoe" .* result="ok" /),
      });
  });

  it('hold a line outside ASCII whole', async () => {
    // The world draws about one such line every two seconds.
    await expect
      .poll(
        async () =>
          (await lokiLines('{job="syslog", app="sshd"} |= "SHA256:q1XkT…Zp4"', t0)).map(
            ({ line }) => line
          ),
        WAIT
      )
      .toContainEqual(
        expect.stringMatching(
          /^Accepted publickey for bluebanquise from 10\.10\.0\.1 port .*ED25519 SHA256:q1XkT…Zp4\n$/
        )
      );
  });
});

// What the Logs page asks Loki, through Apache and BBUI, against the filters themselves
// (`compileLogQuery`, which the demo runs) on every line of the same time. That time is over, and its
// lines are in Loki, before the first question: no line comes between two of them.
describe('the queries of the Logs filters', () => {
  const jdoe = { user: 'jdoe', password: PASSWORDS.jdoe };
  const ALL: LogFilter = { host: '', group: '', rack: '', unit: '', levels: [], contains: '' };
  const XID = 'GPU has fallen off the bus';
  let logs: LogsConfig;
  let hosts: (Place & { name: string })[];
  let start = 0;
  let end = 0;
  let all: LogLine[] = [];

  async function answer<T>(path: string): Promise<T> {
    const res = await call(`${HTTP}/webui/${path}`, jdoe);
    expect(res.status, path.slice(0, 200)).toBe(200);
    return (await res.json()) as T;
  }
  /** The lines of the filters, one question after the other. */
  async function linesOf(filter: Partial<LogFilter>, config = logs): Promise<LogLine[]> {
    const { run, error } = logQueries({ ...ALL, ...filter }, config, hostsOfIn(hosts));
    expect(error).toBeNull();
    const result: LokiQueryResponse['data']['result'] = [];
    for (const query of run) {
      const params = new URLSearchParams({
        query,
        start: `${start}000000`,
        end: `${end}000000`,
        limit: String(LOG_QUERY_LIMIT),
      });
      const path = `bbui/relay/loki/loki/api/v1/query_range?${params}`;
      result.push(...(await answer<LokiQueryResponse>(path)).data.result);
    }
    const lines = fromLoki(
      { status: 'success', data: { resultType: 'streams', result } },
      logs.labels
    );
    // Below its limit Loki leaves nothing out.
    expect(lines.length).toBeLessThan(LOG_QUERY_LIMIT);
    return lines;
  }
  /** Waits for a line; `expect.poll` works in a test alone, not before them. */
  const inLoki = (query: string, from: number) =>
    vi.waitFor(async () => expect(await lokiLines(query, from)).not.toEqual([]), WAIT);
  /** Has the packs write a line, and gives its time once Loki has it. */
  async function mark(host: string): Promise<number> {
    const from = Date.now();
    const res = await call(`${HTTP}/webui/supervision/api/hosts/${host}/probe`, {
      ...jdoe,
      method: 'POST',
      json: {},
    });
    expect(res.status).toBe(202);
    const query = `{job="syslog", host="mg1"} |= "hosts=\\"${host}\\""`;
    await inLoki(query, from);
    return Date.now();
  }

  beforeAll(async () => {
    logs = validateConfig(await answer('bbui/config.json'), LIVE_DEFAULTS).config.logs;
    hosts = fromFederator(
      await answer<FederatorHosts>('cluster/api/hosts'),
      DEFAULT_GROUP_PREFIXES
    );
    await resetWorld();
    // Whole seconds: Loki moves the time of a count to the next one, and not that of the lines.
    start = Math.floor(Date.now() / 1000) * 1000;
    await write('scenario', { id: 'gpu' });
    await write('scenario/next', {});
    await write('scenario/next', {});
    await inLoki(`{job="syslog"} |= "${XID}"`, start);
    end = Math.ceil((await mark('c005')) / 1000) * 1000;
    await vi.waitFor(() => expect(Date.now()).toBeGreaterThan(end), WAIT);
    // Written after `end`: Alloy sends in order, so Loki has all that came before.
    await mark('c006');
    all = await linesOf({});
  }, 120_000);

  /** Ten hosts that wrote, among others. */
  const ten = () =>
    [...new Set(all.map((l) => l.host!))].filter((h) => /^c\d+$/.test(h)).slice(-10);
  const cases: { name: string; filter: () => Partial<LogFilter> }[] = [
    { name: 'one host', filter: () => ({ only: 'g042' }) },
    { name: 'a node set', filter: () => ({ host: fold(ten()) }) },
    { name: 'prefixes', filter: () => ({ host: 'c00, g04' }) },
    { name: 'a group', filter: () => ({ group: 'fn_gpu' }) },
    { name: 'a rack', filter: () => ({ rack: 'g03' }) },
    { name: 'a rack and a group', filter: () => ({ rack: 'g03', group: 'fn_gpu' }) },
    { name: 'a unit', filter: () => ({ unit: 'kernel' }) },
    { name: 'a text in another case', filter: () => ({ contains: XID.toUpperCase() }) },
    { name: 'a text with quotes', filter: () => ({ contains: 'USER="JDOE" pack="supervision"' }) },
    { name: 'a text with signs', filter: () => ({ contains: '(PCI:0000:c1:00): 79, ' }) },
    { name: 'a level', filter: () => ({ levels: ['error'] }) },
    {
      name: 'all of them',
      filter: () => ({
        host: 'g',
        group: 'fn_gpu',
        unit: 'kernel',
        contains: 'xid',
        levels: ['error'],
      }),
    },
  ];
  it.each(cases)('give the lines that the filters keep, on $name', async ({ filter }) => {
    const kept = all.filter(compileLogQuery({ ...ALL, ...filter() }, placesOf(hosts)));
    expect(kept.length).toBeGreaterThan(0);
    expect(kept.length).toBeLessThan(all.length);
    expect(await linesOf(filter())).toEqual(kept);
  });

  it.each(cases.filter(({ filter }) => filter().levels === undefined))(
    'count by level the lines that the filters keep, on $name',
    async ({ filter }) => {
      const kept = all.filter(compileLogQuery({ ...ALL, ...filter() }, placesOf(hosts)));
      const { run } = logQueries({ ...ALL, ...filter() }, logs, hostsOfIn(hosts));
      const answers: LokiCountResponse[] = [];
      for (const query of run) {
        const params = new URLSearchParams({
          query: countOf(query, logs, `${end - start}ms`),
          start: `${end}000000`,
          end: `${end}000000`,
          step: '1s',
        });
        answers.push(await answer(`bbui/relay/loki/loki/api/v1/query_range?${params}`));
      }
      expect(countsFromLoki(answers, logs.labels)).toEqual(
        Object.fromEntries(
          LOG_LEVELS.map((level) => [level, kept.filter((l) => l.level === level).length])
        )
      );
    }
  );

  it('count up to now, as the page asks', async () => {
    const filter = { ...ALL, only: 'g042', contains: XID };
    const [query] = logQueries(filter, logs, hostsOfIn(hosts)).run;
    const params = new URLSearchParams({
      query: countOf(query!, logs, '1800s'),
      since: '1s',
      step: '1s',
    });
    const counted = await answer<LokiCountResponse>(
      `bbui/relay/loki/loki/api/v1/query_range?${params}`
    );
    expect(countsFromLoki([counted], logs.labels).error).toBeGreaterThan(0);
  });

  it('give the same lines of a group with the label of the site and without it', async () => {
    expect(logs.labels.group).toBe('fn');
    const unlabelled = { ...logs, labels: { ...logs.labels, group: null } };
    const places = placesOf(hosts);
    const groups = [...new Set(all.map((l) => places.get(l.host!)!.group))];
    expect(groups.length).toBeGreaterThan(1);
    for (const group of groups) {
      const lines = await linesOf({ group });
      expect(lines.length, group).toBeGreaterThan(0);
      expect(await linesOf({ group }, unlabelled), group).toEqual(lines);
    }
  });

  it('take 1000 names of hosts in two questions', async () => {
    const host = 'c[001-1000]';
    expect(logQueries({ ...ALL, host }, logs, hostsOfIn(hosts)).run).toHaveLength(2);
    const lines = await linesOf({ host });
    expect(lines.length).toBeGreaterThan(0);
    expect(lines).toEqual(all.filter(compileLogQuery({ ...ALL, host }, placesOf(hosts))));
  });
});
