import { createServer as createHttp, type Server } from 'node:http';
import { createServer as createTcp, type Socket } from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { readStepAlert } from './step-alert';

const N = Date.UTC(2026, 11, 21, 10, 0, 0);

type FixAlert = { labels: Record<string, string>; state: string; activeAt: string };
type FixRule = { name: string; duration: number; alerts: FixAlert[] };

const closers: Array<() => Promise<void>> = [];
afterEach(async () => {
  await Promise.all(closers.splice(0).map((close) => close()));
});

async function listen(server: Server | ReturnType<typeof createTcp>): Promise<string> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  closers.push(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

/** A stand-in Prometheus: answers `/api/v1/rules` with `body`, records the requests' URLs. */
async function prometheus(
  answer: { status?: number; body: unknown } | string
): Promise<{ url: string; queries: URL[] }> {
  const queries: URL[] = [];
  const url = await listen(
    createHttp((req, res) => {
      queries.push(new URL(req.url ?? '', 'http://x'));
      res.statusCode = typeof answer === 'string' ? 200 : (answer.status ?? 200);
      res.end(typeof answer === 'string' ? answer : JSON.stringify(answer.body));
    })
  );
  return { url, queries };
}

const groups = (...rules: FixRule[][]) => ({
  status: 'success',
  data: {
    groups: rules.map((rs, i) => ({
      name: `g${i}`,
      rules: rs.map((r) => ({ type: 'alerting', ...r })),
    })),
  },
});

const at = (ms: number) => new Date(ms).toISOString();
const alert = (host: string | undefined, state: string, activeAt: string): FixAlert => ({
  labels: host === undefined ? { alertname: 'X' } : { alertname: 'X', host },
  state,
  activeAt,
});

async function read(url: string, name: string, hosts: string, timeoutMs?: number) {
  return readStepAlert({ prometheus: url, now: () => N, timeoutMs }, { name, hosts });
}

describe('readStepAlert', () => {
  it('counts a pending alert and its time left', async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'DemoGPUThermalThrottling',
          duration: 20,
          alerts: [
            { ...alert('g042', 'pending', at(N - 7500)), labels: { host: 'g042', gpu: '2' } },
          ],
        },
      ]),
    });
    expect(await read(p.url, 'DemoGPUThermalThrottling', 'g042')).toMatchObject({
      name: 'DemoGPUThermalThrottling',
      hosts: 'g042',
      for_s: 20,
      total: 1,
      pending: 1,
      firing: 0,
      left_s: 13,
      error: null,
    });
    expect(p.queries[0].pathname).toBe('/api/v1/rules');
    expect(p.queries[0].searchParams.get('type')).toBe('alert');
    expect(p.queries[0].searchParams.getAll('rule_name[]')).toEqual(['DemoGPUThermalThrottling']);
  });

  it('counts firing on every host, with no countdown', async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'DemoHostDown',
          duration: 10,
          alerts: ['c129', 'c130', 'c131'].map((h) => alert(h, 'firing', at(N - 60000))),
        },
      ]),
    });
    expect(await read(p.url, 'DemoHostDown', 'c[129-131]')).toMatchObject({
      total: 3,
      firing: 3,
      pending: 0,
      left_s: null,
    });
  });

  it('mixes firing and pending', async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'X',
          duration: 15,
          alerts: [
            alert('c129', 'firing', at(N - 60000)),
            alert('c130', 'firing', at(N - 60000)),
            alert('c131', 'pending', at(N - 5000)),
          ],
        },
      ]),
    });
    expect(await read(p.url, 'X', 'c[129-131]')).toMatchObject({
      total: 3,
      firing: 2,
      pending: 1,
      left_s: 10,
    });
  });

  it('counts a host with two alerts once, as firing', async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'X',
          duration: 10,
          alerts: [alert('g042', 'firing', at(N - 60000)), alert('g042', 'pending', at(N - 1000))],
        },
      ]),
    });
    expect(await read(p.url, 'X', 'g042')).toMatchObject({
      total: 1,
      firing: 1,
      pending: 0,
      left_s: null,
    });
  });

  it('ignores other hosts and alerts without a host', async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'X',
          duration: 10,
          alerts: [
            alert('c212', 'firing', at(N - 60000)),
            alert(undefined, 'pending', at(N - 1000)),
          ],
        },
      ]),
    });
    expect(await read(p.url, 'X', 'g042')).toMatchObject({
      total: 1,
      firing: 0,
      pending: 0,
      left_s: null,
      error: null,
    });
  });

  it('a loaded rule with no alert yet: no error, and nothing pending or firing', async () => {
    const p = await prometheus({ body: groups([{ name: 'X', duration: 10, alerts: [] }]) });
    expect(await read(p.url, 'X', 'c[129-131]')).toEqual({
      name: 'X',
      hosts: 'c[129-131]',
      for_s: 10,
      total: 3,
      pending: 0,
      firing: 0,
      left_s: null,
      error: null,
    });
  });

  it('gives 0 for an alert past its for', async () => {
    const p = await prometheus({
      body: groups([
        { name: 'X', duration: 20, alerts: [alert('g042', 'pending', at(N - 30000))] },
      ]),
    });
    expect(await read(p.url, 'X', 'g042')).toMatchObject({ pending: 1, left_s: 0 });
  });

  it("reads Prometheus's time format", async () => {
    const p = await prometheus({
      body: groups([
        {
          name: 'X',
          duration: 10,
          alerts: [alert('g042', 'pending', '2026-12-21T11:00:00.123456789+01:00')],
        },
      ]),
    });
    const now = () => Date.UTC(2026, 11, 21, 10, 0, 5, 123);
    expect(
      await readStepAlert({ prometheus: p.url, now }, { name: 'X', hosts: 'g042' })
    ).toMatchObject({ pending: 1, left_s: 5 });
  });

  it('adds the alerts of a name in two groups, for_s from the first rule', async () => {
    const p = await prometheus({
      body: groups(
        [{ name: 'X', duration: 30, alerts: [alert('c129', 'firing', at(N - 60000))] }],
        [{ name: 'X', duration: 5, alerts: [alert('c130', 'pending', at(N - 2000))] }]
      ),
    });
    expect(await read(p.url, 'X', 'c[129-130]')).toMatchObject({
      for_s: 30,
      firing: 1,
      pending: 1,
      left_s: 3,
    });
  });

  describe('the errors', () => {
    const base = { for_s: null, pending: 0, firing: 0, left_s: null };

    it('names a rule that is not loaded', async () => {
      const p = await prometheus({ body: groups([{ name: 'Other', duration: 1, alerts: [] }]) });
      expect(await read(p.url, 'X', 'c[129-131]')).toMatchObject({
        ...base,
        total: 3,
        error: 'X is not loaded in Prometheus',
      });
    });

    it('reports a status other than 200', async () => {
      const p = await prometheus({ status: 503, body: {} });
      expect(await read(p.url, 'X', 'g042')).toMatchObject({
        ...base,
        total: 1,
        error: 'Prometheus answered 503',
      });
    });

    it('reports a body that is not JSON', async () => {
      const p = await prometheus('<html>');
      expect((await read(p.url, 'X', 'g042')).error).toBe(
        'Prometheus answered something else than JSON'
      );
    });

    it('reports JSON that is not rules', async () => {
      for (const body of [{}, { data: {} }, { data: { groups: [{ rules: 3 }] } }, null, []]) {
        const p = await prometheus({ body });
        expect((await read(p.url, 'X', 'g042')).error).toBe(
          'Prometheus answered something else than rules'
        );
      }
    });

    it('reports a timeout within its time', async () => {
      const sockets: Socket[] = [];
      const url = await listen(createTcp((s) => void sockets.push(s)));
      closers.unshift(async () => {
        for (const s of sockets) s.destroy();
      });
      const t0 = Date.now();
      const state = await read(url, 'X', 'g042', 500);
      expect(Date.now() - t0).toBeLessThan(1500);
      expect(state).toMatchObject({ ...base, total: 1, error: 'timed out after 500 ms' });
    });

    it('reports a refused connection', async () => {
      const server = createTcp();
      const url = await listen(server);
      await new Promise<void>((resolve) => server.close(() => resolve()));
      const state = await read(url, 'X', 'g042');
      expect(state.error).toEqual(expect.any(String));
      expect(state).toMatchObject({ ...base, total: 1 });
    });
  });
});
