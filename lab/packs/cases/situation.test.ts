import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '../client.ts';
import { reportAll } from '../report.ts';
import type { Pack, Run } from '../seen.ts';
import { askAll, askPack, expectedCases, type PackCases, type Situation } from './situation.ts';

let server: Server;
let base: string;
/** What was done, in order: the paths asked, and what the situations say. */
let done: string[];

beforeEach(async () => {
  done = [];
  // askPack shows the whole error of a failure.
  vi.spyOn(console, 'error').mockImplementation(() => {});
  server = createServer((req, res) => {
    done.push(req.url!);
    // A request that gets no answer.
    if (req.url === '/cut') {
      req.socket.destroy();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  await new Promise<void>((listening) => server.listen(0, '127.0.0.1', listening));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  vi.restoreAllMocks();
  await new Promise((closed) => server.close(closed));
});

const says = (what: string) => async () => void done.push(what);
const fails = (what: string) => async () => {
  done.push(what);
  throw new Error(`${what} failed`);
};
const both = (what: () => Promise<void>) => ({ real: what, lab: what });
const get = (path: string) => ({
  name: path,
  step: { method: 'GET', path: () => `/${path}`, status: 200 },
});
/** A situation on c001 of each side, that prepares nothing. */
const situation = (name: string, more: Partial<Situation<Client>> = {}): Situation<Client> => ({
  name,
  real: { host: 'c001', prepare: async () => {} },
  lab: { host: 'c001', prepare: async () => {} },
  ...more,
});
const ask = (situations: Situation<Client>[]) =>
  askPack('operation', new Client('real', base), situations);

describe('askPack', () => {
  it('does what a situation says, in order, on the side of the client', async () => {
    const situations = [
      situation('a', {
        real: { host: 'c001', prepare: says('prepare real') },
        lab: { host: 'c017', prepare: says('prepare lab') },
        first: [get('first')],
        cases: [
          { ...get('one'), before: { real: says('before real'), lab: says('before lab') } },
          get('two'),
        ],
        after: { real: says('after real'), lab: says('after lab') },
      }),
      situation('b', { cases: [get('three')] }),
    ];
    const read = async (c: Client, { name }: Situation<Client>, host: string) =>
      void done.push(`read ${name} of ${host} on ${c.side}`);
    const run = await askPack('operation', new Client('lab', base), situations, read);
    expect(done).toEqual([
      'prepare lab',
      '/first',
      'read a of c017 on lab',
      'before lab',
      '/one',
      '/two',
      'after lab',
      'read b of c001 on lab',
      '/three',
    ]);
    expect(run).toMatchObject({ pack: 'operation', side: 'lab', failure: null });
    expect(run.seen.map((seen) => `${seen.case} of ${seen.host}`)).toEqual([
      'a/first of c017',
      'a/one of c017',
      'a/two of c017',
      'b/three of c001',
    ]);
  });

  it.each<[string, Partial<Situation<Client>>, string[], string]>([
    [
      'its prepare',
      { real: { host: 'c001', prepare: fails('prepare') } },
      ['prepare'],
      'preparing a: prepare failed',
    ],
    [
      'a before',
      { cases: [get('one'), { ...get('two'), before: both(fails('before')) }] },
      ['/one', 'before'],
      'preparing a/two: before failed',
    ],
    ['a case', { cases: [get('cut'), get('two')] }, ['/cut'], 'asking a: a/cut: '],
  ])('runs after when %s has thrown, and stops there', async (_what, more, before, failure) => {
    const rest = situation('b', { cases: [get('three')] });
    const clean = await ask([situation('a', { ...more, after: both(says('after')) }), rest]);
    expect(done).toEqual([...before, 'after']);
    expect(clean.failure).toContain(failure);

    // The failure of `after` does not hide the first one.
    const dirty = await ask([situation('a', { ...more, after: both(fails('after')) }), rest]);
    expect(dirty.failure).toBe(clean.failure);
    expect(console.error).toHaveBeenLastCalledWith(
      expect.stringContaining('after a'),
      expect.objectContaining({ message: 'after failed' })
    );
  });

  it('stops at an after that fails alone, and keeps what was seen', async () => {
    const run = await ask([
      situation('a', { cases: [get('one')], after: both(fails('after')) }),
      situation('b', { cases: [get('two')] }),
    ]);
    expect(run.failure).toBe('after a: after failed');
    expect(run.seen.map((seen) => seen.case)).toEqual(['a/one']);
  });
});

it('stops one pack on one side, and the report shows every pack and fails', async () => {
  const pack = (name: Pack, situations: Situation<Client>[]): PackCases => ({
    pack: name,
    ask: (side) => askPack(name, new Client(side, base), situations),
    expected: expectedCases(situations),
    exceptions: [],
  });
  const packs = [
    pack('supervision', [
      situation('a', {
        real: { host: 'c001', prepare: fails('prepare') },
        cases: [get('one')],
      }),
    ]),
    pack('operation', [situation('b', { cases: [get('two')] })]),
  ];
  const runs: Run[] = [...(await askAll(packs, 'real')), ...(await askAll(packs, 'lab'))];
  expect(runs.map(({ pack: name, side, seen }) => [name, side, seen.map((s) => s.case)])).toEqual([
    ['supervision', 'real', []],
    ['operation', 'real', ['b/two']],
    ['supervision', 'lab', ['a/one']],
    ['operation', 'lab', ['b/two']],
  ]);

  const files = new Map([
    ...runs.map((run): [string, string] => [`${run.pack}.${run.side}.json`, JSON.stringify(run)]),
    ['packs.log', ''],
    ['site.log', ''],
  ]);
  const read = (name: string) => files.get(name)!;
  const { ok, text } = reportAll(packs, 'the source', read);
  expect(ok).toBe(false);
  expect(text).toContain('lab-packs: supervision, the source');
  expect(text).toContain('the real side stopped: preparing a: prepare failed');
  expect(text).toContain('lab-packs: operation, the source');
  // The failure is Supervision's alone.
  expect(reportAll(packs.slice(1), 'the source', read).ok).toBe(true);
});

it('expects the status and the parts of each case, and the host where it is listed', () => {
  const step = { method: 'POST', path: () => '/api/power', status: 202 };
  const expected = expectedCases([
    situation('a', { first: [{ ...get('summary'), listed: true }] }),
    situation('b', {
      cases: [
        { name: 'on', step: { ...step, follow: true } },
        { name: 'refused', step: { ...step, status: 400 } },
      ],
    }),
  ]);
  expect([...expected]).toEqual([
    ['a/summary', { status: 200, parts: ['answer'], listed: true }],
    ['b/on', { status: 202, parts: ['answer', 'job', 'audit'] }],
    ['b/refused', { status: 400, parts: ['answer', 'audit'] }],
  ]);
});
