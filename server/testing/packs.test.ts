import { describe, expect, it } from 'vitest';
import { fold } from '../../src/data/nodeset';
import type {
  FederatorHosts,
  PackJob,
  SlurmHosts,
  SummaryV1,
  SupervisionHostDetail,
} from '../../src/data/wire';
import { probeLoop } from '../../src/sim/supervision';
import { createWorld, tick } from '../../src/sim/world';
import { failure } from '../db/testing';
import { playedPacks } from './packs';

const NOW = Date.UTC(2026, 11, 28, 9);
const PACKS = 'http://packs.invalid/webui';
const NODE = 'c001';

function setup(options?: { proposed?: boolean }) {
  const world = createWorld(NOW);
  const packs = playedPacks(world, options);
  const call = (method: string, path: string, body?: unknown, user = 'bbui') =>
    packs(`${PACKS}/${path}`, {
      method,
      headers: {
        Authorization: `Basic ${btoa(`${user}:${user}-pw`)}`,
        ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  const get = async <T>(path: string) => (await (await call('GET', path)).json()) as T;
  const host = () => world.byName.get(NODE)!;
  /** Plays the world until `seconds` after its start. */
  const playTo = (seconds: number) => tick(world, NOW + seconds * 1000, [probeLoop]);
  return { world, packs, call, get, host, playTo };
}
const drain = { hosts: NODE, reason: 'PDU swap' };

describe('playedPacks', () => {
  it('answers in the formats of the packs, on the world', async () => {
    const { get, call, host } = setup();
    const { hosts } = await get<FederatorHosts>('cluster/api/hosts');
    expect(hosts.map((one) => one.host)).toContain(NODE);
    expect(await get<SummaryV1>('supervision/api/summary')).toMatchObject({ pack: 'supervision' });
    expect((await get<SlurmHosts>('slurm/api/hosts')).as_of).toBeGreaterThan(0);
    const reason = { reason: 'PDU swap' };
    const started = await call('POST', `supervision/api/hosts/${NODE}/maintenance`, reason);
    expect([started.status, host().sup.maintenance]).toMatchObject([
      200,
      { by: 'bbui', reason: 'PDU swap' },
    ]);
    const asked = await call('POST', 'slurm/api/drain', drain);
    expect(asked.status).toBe(202);
    const { job } = (await asked.json()) as { job: string };
    expect(await get<PackJob>(`slurm/api/jobs/${job}`)).toMatchObject({ job, by: 'bbui' });
    const { jobs } = await get<{ jobs: PackJob[] }>(`slurm/api/jobs?host=${NODE}`);
    expect(jobs.map((one) => one.job)).toContain(job);
  });

  it('checks the login, the type of a write and the level as the packs do', async () => {
    const { packs, call } = setup();
    const url = `${PACKS}/slurm/api/drain`;
    expect((await packs(url)).status).toBe(401);
    const wrong = { Authorization: `Basic ${btoa('bbui:no')}` };
    expect((await packs(url, { method: 'POST', headers: wrong })).status).toBe(401);
    const right = { Authorization: `Basic ${btoa('bbui:bbui-pw')}` };
    expect((await packs(url, { method: 'POST', headers: right, body: '{}' })).status).toBe(415);
    expect((await call('POST', 'slurm/api/drain', drain, 'akim')).status).toBe(403);
    expect((await call('GET', 'slurm/api/drain')).status).toBe(405);
    expect((await call('GET', 'slurm/api/nope')).status).toBe(404);
  });

  it('does a request later, that gets no answer in time', async () => {
    const { packs, call } = setup();
    const run = packs.delay('slurm/api/hosts');
    await expect(call('GET', 'slurm/api/hosts')).rejects.toThrow('fetch failed');
    expect((await call('GET', 'slurm/api/hosts')).status).toBe(200);
    await run();
  });

  it('gives the account of the worker another level', async () => {
    const { packs, call } = setup();
    packs.setLevel('viewer');
    expect((await call('GET', 'slurm/api/hosts')).status).toBe(403);
    expect((await call('GET', 'slurm/api/summary')).status).toBe(200);
    packs.setLevel('operator');
    expect((await call('GET', 'slurm/api/hosts')).status).toBe(200);
  });

  it("gives Apache's page for a pack that nobody plays", async () => {
    const { call } = setup();
    const answer = await call('GET', 'nope/api/hosts');
    expect(answer.status).toBe(404);
    expect(await failure(answer.json())).toBeInstanceOf(SyntaxError);
  });

  it('a silent pack does nothing until it speaks again, and the others go on', async () => {
    const { packs, call, host } = setup();
    const speak = packs.silence('slurm');
    expect(await failure(call('POST', 'slurm/api/drain', drain))).toMatchObject({
      message: 'fetch failed',
      cause: { code: 'ECONNREFUSED' },
    });
    expect(host().slurm!.drain).toBe(false);
    expect((await call('GET', 'supervision/api/summary')).status).toBe(200);
    speak();
    expect((await call('GET', 'slurm/api/hosts')).status).toBe(200);
  });

  it('loses one answer of a path, once the pack has done what it was asked', async () => {
    const { packs, call, host } = setup();
    const path = `supervision/api/hosts/${NODE}/maintenance`;
    packs.loseAnswer(path);
    expect((await call('GET', 'supervision/api/summary')).status).toBe(200);
    expect(await failure(call('POST', path, { reason: 'PDU swap' }))).toMatchObject({
      message: 'fetch failed',
      cause: { code: 'ECONNRESET' },
    });
    expect(host().sup.maintenance).toMatchObject({ by: 'bbui' });
    expect((await call('DELETE', path, { reason: 'PDU swap' })).status).toBe(200);
  });

  it('names the job that asked for the last pass of a host, and none after a regular one', async () => {
    const { world, call, get, playTo } = setup();
    const requestId = async () =>
      (await get<SupervisionHostDetail>(`supervision/api/hosts/${NODE}`)).probes!.request_id;
    expect(await requestId()).toBeNull();
    const asked = await call('POST', `supervision/api/hosts/${NODE}/probe`);
    const { job } = (await asked.json()) as { job: string };
    playTo(2);
    expect(await requestId()).toBeNull();
    playTo(3);
    expect(await requestId()).toBe(job);
    playTo(3 + world.packs.supervision.refresh);
    expect(await requestId()).toBeNull();
  });

  it('reads Slurm every 30 s, but not during a job: right after it, and 5 s later', async () => {
    const { world, call, get, playTo } = setup();
    /** When Slurm was last read, in seconds from the start, which every answer gives. */
    const readAt = async () => {
      const list = await get<SlurmHosts>('slurm/api/hosts');
      const summary = await get<SummaryV1>('slurm/api/summary');
      const times = [list, ...list.hosts, summary, ...Object.values(summary.hosts)];
      const [at, ...others] = new Set(times.map((one) => one.as_of));
      expect(others).toEqual([]);
      return at! - NOW / 1000;
    };
    expect(await readAt()).toBe(-9);
    // 160 ms a node: 40 s.
    const nodes = world.hosts.filter(({ slurm }) => slurm !== null).slice(0, 250);
    const hosts = fold(nodes.map(({ inv }) => inv.name));
    expect((await call('POST', 'slurm/api/drain', { ...drain, hosts })).status).toBe(202);
    const reads: [number, number][] = [];
    for (const at of [20, 22, 39, 40, 44, 45, 50, 51, 80, 81]) {
      playTo(at);
      reads.push([at, await readAt()]);
    }
    expect(reads).toEqual([
      [20, -9],
      [22, -9],
      [39, -9],
      [40, 40],
      [44, 40],
      [45, 45],
      [50, 45],
      [51, 51],
      [80, 51],
      [81, 81],
    ]);
  });

  it('answers as the packs of today, without what BBUI proposes to them', async () => {
    const [today, proposed] = [setup({ proposed: false }), setup()];
    const status = async ({ call }: typeof today) =>
      (await call('GET', 'supervision/api/groups')).status;
    expect([await status(today), await status(proposed)]).toEqual([404, 200]);
    const first = async ({ get }: typeof today) =>
      (await get<FederatorHosts>('cluster/api/hosts')).hosts[0];
    expect(await first(today)).not.toHaveProperty('groups');
    expect(await first(proposed)).toHaveProperty('groups');
  });

  it("gives Apache's page on every route of a pack that is not installed", async () => {
    const { packs, call, host } = setup();
    const putBack = packs.remove('slurm');
    for (const [method, path, body] of [
      ['GET', 'slurm/api/hosts', undefined],
      ['POST', 'slurm/api/drain', drain],
    ] as const) {
      const answer = await call(method, path, body);
      expect([answer.status, answer.headers.get('content-type')]).toEqual([404, 'text/html']);
      expect(await failure(answer.json())).toBeInstanceOf(SyntaxError);
    }
    expect(host().slurm!.drain).toBe(false);
    expect((await call('GET', 'supervision/api/summary')).status).toBe(200);
    putBack();
    expect((await call('GET', 'slurm/api/hosts')).status).toBe(200);
  });

  it('gives up with its signal, before the pack does anything', async () => {
    const { packs, host } = setup();
    const headers = {
      Authorization: `Basic ${btoa('bbui:bbui-pw')}`,
      'Content-Type': 'application/json',
    };
    const signal = AbortSignal.abort();
    const url = `${PACKS}/supervision/api/hosts/${NODE}/maintenance`;
    const body = '{"reason":"PDU swap"}';
    expect(await failure(packs(url, { method: 'POST', headers, body, signal }))).toMatchObject({
      name: 'AbortError',
    });
    expect(host().sup.maintenance).toBeNull();
  });
});
