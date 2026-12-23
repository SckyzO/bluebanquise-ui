import { createServer as createHttp, type Server } from 'node:http';
import { createServer as createTcp, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { checkHealth, unhealthyMessage, waitHealthy, type HealthReport } from './health';

type Canned = { status?: number; body?: unknown };
type Routes = Record<string, Canned>;

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function listen(server: Server | ReturnType<typeof createTcp>): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A stand-in that answers the canned JSON of each path (query included), 404 otherwise. */
function standIn(routes: Routes): Promise<string> {
  return listen(
    createHttp((req, res) => {
      const route = routes[req.url ?? ''];
      res.statusCode = route ? (route.status ?? 200) : 404;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(route?.body ?? {}));
    })
  );
}

/** A server that accepts and never answers. Its sockets are destroyed when it closes. */
async function mute(): Promise<string> {
  const sockets: Socket[] = [];
  const server = createTcp((socket) => {
    sockets.push(socket);
  });
  const url = await listen(server);
  closers.unshift(async () => {
    for (const socket of sockets) socket.destroy();
  });
  return url;
}

const NOW = 1_700_000_000_000;

/** What the Loki stand-in was asked on its query_range path, decoded. */
type LogsQuery = {
  query: string | null;
  limit: string | null;
  start: string | null;
  end: string | null;
};

/**
 * A Loki stand-in: `/ready` answers `readyStatus`, `/loki/api/v1/query_range` answers one stream
 * holding `values` (none gives an empty result) and records what it was asked.
 */
async function lokiStandIn(
  opts: { readyStatus?: number; values?: Array<[string, string]> } = {}
): Promise<{ url: string; asked: LogsQuery[] }> {
  const asked: LogsQuery[] = [];
  const url = await listen(
    createHttp((req, res) => {
      const parsed = new URL(req.url ?? '', 'http://stand-in');
      res.setHeader('content-type', 'application/json');
      if (parsed.pathname === '/ready') {
        res.statusCode = opts.readyStatus ?? 200;
        res.end('ready');
      } else if (parsed.pathname === '/loki/api/v1/query_range') {
        const get = (key: string) => parsed.searchParams.get(key);
        asked.push({
          query: get('query'),
          limit: get('limit'),
          start: get('start'),
          end: get('end'),
        });
        const values = opts.values ?? [];
        res.end(
          JSON.stringify({
            status: 'success',
            data: {
              resultType: 'streams',
              result: values.length > 0 ? [{ stream: { job: 'syslog' }, values }] : [],
            },
          })
        );
      } else {
        res.statusCode = 404;
        res.end('{}');
      }
    })
  );
  return { url, asked };
}

const GOOD_RULE = { name: 'a', health: 'ok', lastError: '' };
const file = (name: string) => `/etc/prometheus/rules/prod/${name}`;

function promRoutes(
  over: { targets?: Array<{ health: string }>; rules?: unknown[]; files?: string[] } = {}
): Routes {
  const files = over.files ?? ['ntp.yml'];
  return {
    '/-/ready': { body: 'ready' },
    '/api/v1/targets?state=active': {
      body: { data: { activeTargets: over.targets ?? [{ health: 'up' }, { health: 'down' }] } },
    },
    '/api/v1/rules': {
      body: {
        data: { groups: files.map((f) => ({ file: file(f), rules: over.rules ?? [GOOD_RULE] })) },
      },
    },
  };
}

async function run(opts: {
  prom?: Routes;
  am?: Routes;
  prometheus?: string;
  loki?: string;
  alloy?: Routes;
  bbui?: Routes;
  lag?: number;
  prodRules?: string[];
  timeoutMs?: number;
}): Promise<HealthReport> {
  const prometheus = opts.prometheus ?? (await standIn(opts.prom ?? promRoutes()));
  const alertmanager = await standIn(opts.am ?? { '/-/ready': { body: 'ready' } });
  const loki =
    opts.loki ?? (await lokiStandIn({ values: [[`${NOW - 3000}000000`, 'a line']] })).url;
  const alloy = await standIn(opts.alloy ?? { '/-/ready': { body: 'ready' } });
  const bbui = await standIn(opts.bbui ?? { '/readyz': { body: 'ok' } });
  return checkHealth({
    world: () => ({ now: NOW }) as never,
    now: () => NOW + (opts.lag ?? 300),
    prometheus,
    alertmanager,
    loki,
    alloy,
    bbui,
    prodRules: opts.prodRules ?? ['ntp.yml'],
    timeoutMs: opts.timeoutMs,
  });
}

const part = (report: HealthReport, name: string) => report.parts.find((p) => p.name === name)!;

describe('checkHealth', () => {
  it('is ok when every part is', async () => {
    const report = await run({});
    expect(report.ok).toBe(true);
    expect(report.parts.map((p) => [p.name, p.ok])).toEqual([
      ['site', true],
      ['prometheus', true],
      ['targets', true],
      ['rules', true],
      ['alertmanager', true],
      ['loki', true],
      ['logs', true],
      ['alloy', true],
      ['bbui', true],
    ]);
    expect(part(report, 'site').detail).toBe('lag 300 ms');
    expect(part(report, 'targets').detail).toBe('2 targets');
  });

  it('asks Loki for the last minute and says the age of its last line', async () => {
    const now = NOW + 300;
    const loki = await lokiStandIn({ values: [[`${now - 3000}000000`, 'a line']] });
    const report = await run({ loki: loki.url });
    expect(part(report, 'loki').ok).toBe(true);
    expect(part(report, 'logs')).toEqual({ name: 'logs', ok: true, detail: 'last line 3 s ago' });
    expect(loki.asked).toEqual([
      { query: '{job="syslog"}', limit: '1', start: `${now - 60_000}000000`, end: `${now}000000` },
    ]);
  });

  it('fails Loki when its /ready answers 503', async () => {
    const loki = await lokiStandIn({ readyStatus: 503 });
    const report = await run({ loki: loki.url });
    expect(part(report, 'loki').ok).toBe(false);
    expect(part(report, 'loki').detail).toContain('503');
  });

  it('fails the logs on an empty result, with Loki ready', async () => {
    const loki = await lokiStandIn({ values: [] });
    const report = await run({ loki: loki.url });
    expect(part(report, 'loki').ok).toBe(true);
    expect(part(report, 'logs')).toEqual({
      name: 'logs',
      ok: false,
      detail: 'no line in the last minute',
    });
    expect(report.ok).toBe(false);
  });

  it('fails Alloy when its /-/ready answers 503', async () => {
    const report = await run({ alloy: { '/-/ready': { status: 503 } } });
    expect(part(report, 'alloy').ok).toBe(false);
    expect(part(report, 'alloy').detail).toContain('503');
    expect(part(report, 'loki').ok).toBe(true);
  });

  it('fails BBUI when its /readyz answers 503', async () => {
    const report = await run({ bbui: { '/readyz': { status: 503 } } });
    expect(part(report, 'bbui')).toEqual({ name: 'bbui', ok: false, detail: 'status 503' });
    expect(report.ok).toBe(false);
  });

  it('does not hang on a mute Loki', async () => {
    const started = Date.now();
    const report = await run({ loki: await mute(), timeoutMs: 500 });
    expect(Date.now() - started).toBeLessThan(1500);
    for (const name of ['loki', 'logs']) {
      expect(part(report, name)).toEqual({ name, ok: false, detail: 'timed out after 500 ms' });
    }
    for (const name of ['site', 'prometheus', 'targets', 'rules', 'alertmanager', 'alloy']) {
      expect(part(report, name).ok).toBe(true);
    }
  });

  it('fails the site when its clock lags by 2500 ms', async () => {
    const report = await run({ lag: 2500 });
    expect(report.ok).toBe(false);
    expect(part(report, 'site')).toEqual({ name: 'site', ok: false, detail: 'lag 2500 ms' });
  });

  it('fails the targets when one was not scraped yet', async () => {
    const report = await run({
      prom: promRoutes({ targets: [{ health: 'up' }, { health: 'unknown' }] }),
    });
    expect(part(report, 'targets')).toEqual({
      name: 'targets',
      ok: false,
      detail: '1 target not scraped yet',
    });
    expect(report.ok).toBe(false);
  });

  it('fails the rules on an erring rule and names it', async () => {
    const bad = { name: 'CpuHigh', health: 'err', lastError: 'many-to-many matching' };
    const report = await run({ prom: promRoutes({ rules: [GOOD_RULE, bad] }) });
    const rules = part(report, 'rules');
    expect(rules.ok).toBe(false);
    expect(rules.detail).toContain('CpuHigh');
    expect(rules.detail).toContain('many-to-many matching');
  });

  it('fails the rules while one was not evaluated yet', async () => {
    const report = await run({
      prom: promRoutes({ rules: [GOOD_RULE, { name: 'b', health: 'unknown', lastError: '' }] }),
    });
    expect(part(report, 'rules')).toEqual({
      name: 'rules',
      ok: false,
      detail: '1 rules not evaluated yet',
    });
  });

  it('fails the rules when a prod file is not loaded', async () => {
    const report = await run({ prodRules: ['ntp.yml', 'slurm.yml'] });
    const rules = part(report, 'rules');
    expect(rules.ok).toBe(false);
    expect(rules.detail).toContain('slurm.yml');
    expect(rules.detail).not.toContain('ntp.yml');
  });

  it('fails Alertmanager when its /-/ready answers 503', async () => {
    const report = await run({ am: { '/-/ready': { status: 503 } } });
    expect(part(report, 'alertmanager').ok).toBe(false);
    expect(part(report, 'alertmanager').detail).toContain('503');
    expect(part(report, 'prometheus').ok).toBe(true);
  });

  it('does not hang on a mute Prometheus', async () => {
    const started = Date.now();
    const report = await run({ prometheus: await mute(), timeoutMs: 500 });
    expect(Date.now() - started).toBeLessThan(1500);
    for (const name of ['prometheus', 'targets', 'rules']) {
      expect(part(report, name)).toEqual({ name, ok: false, detail: 'timed out after 500 ms' });
    }
    expect(part(report, 'site').ok).toBe(true);
    expect(part(report, 'alertmanager').ok).toBe(true);
    expect(report.ok).toBe(false);
  });

  it('says what a refused connection was', async () => {
    const report = await run({ prometheus: 'http://127.0.0.1:1' });
    expect(part(report, 'prometheus').ok).toBe(false);
    expect(part(report, 'prometheus').detail).not.toBe('');
  });
});

describe('waitHealthy', () => {
  const okReport: HealthReport = {
    ok: true,
    parts: [{ name: 'site', ok: true, detail: 'lag 0 ms' }],
  };
  const badReport: HealthReport = {
    ok: false,
    parts: [{ name: 'site', ok: false, detail: 'lag 9000 ms' }],
  };

  function fake(statuses: number[]) {
    let clock = 1_000_000;
    let calls = 0;
    return {
      calls: () => calls,
      deps: {
        now: () => clock,
        sleep: async (ms: number) => {
          clock += ms;
        },
        fetch: (async () => {
          const status = statuses[Math.min(calls, statuses.length - 1)]!;
          calls += 1;
          return new Response(JSON.stringify(status === 200 ? okReport : badReport), { status });
        }) as unknown as typeof fetch,
      },
    };
  }

  it('gives the ok report after 503, 503, 200', async () => {
    const f = fake([503, 503, 200]);
    expect(await waitHealthy('http://lab/health', 10_000, f.deps)).toEqual(okReport);
    expect(f.calls()).toBe(3);
  });

  it('gives the last report at the deadline, with no call after it', async () => {
    const f = fake([503]);
    expect(await waitHealthy('http://lab/health', 3000, f.deps)).toEqual(badReport);
    expect(f.calls()).toBe(3);
  });

  it('gives null when nothing was read', async () => {
    const f = fake([503]);
    const deps = {
      ...f.deps,
      fetch: (async () => {
        throw new Error('refused');
      }) as unknown as typeof fetch,
    };
    expect(await waitHealthy('http://lab/health', 2000, deps)).toBeNull();
  });
});

describe('unhealthyMessage', () => {
  it('names each failing part with its detail', () => {
    const report = {
      ok: false,
      parts: [
        { name: 'site', ok: true, detail: 'lag 0 ms' },
        { name: 'targets', ok: false, detail: '3 targets not scraped yet' },
        { name: 'rules', ok: false, detail: 'x: boom' },
      ],
    };
    expect(unhealthyMessage(report, 60)).toBe(
      'not healthy after 60 s: targets (3 targets not scraped yet), rules (x: boom)'
    );
  });

  it.each([null, { error: 'Internal error' }, { ok: false, parts: 'x' }, { ok: false, parts: [] }])(
    'says no answer for %j',
    (report) => {
      expect(unhealthyMessage(report, 5)).toBe('not healthy after 5 s: no answer');
    }
  );
});
