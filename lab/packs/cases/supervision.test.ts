import { expect, it } from 'vitest';
import { expectedOf, SITUATIONS } from './supervision.ts';

const casesOf = (situation: (typeof SITUATIONS)[number]) => [
  ...(situation.first ?? []),
  ...(situation.cases ?? []),
];

it('gives each case one name, which travels in a header', () => {
  const names = SITUATIONS.flatMap((s) => casesOf(s).map((c) => `${s.name}/${c.name}`));
  const reads = SITUATIONS.flatMap((s) =>
    ['host', 'events', 'summary', 'hosts', 'exporter'].map((read) => `${s.name}/${read}`)
  );
  const all = [...names, ...reads];
  expect(new Set(all).size).toBe(all.length);
  for (const name of all) expect(name).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
});

it('reads the host in every situation but two', () => {
  expect(SITUATIONS.filter((s) => s.reads !== undefined).map((s) => [s.name, s.reads])).toEqual([
    ['protocol', false],
    ['starting-events', 'events'],
  ]);
});

it('expects every case, with its status and the cause its probes must name', () => {
  const expected = expectedOf(SITUATIONS);
  for (const s of SITUATIONS) {
    for (const c of casesOf(s)) {
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(c.step.method);
      expect(expected.get(`${s.name}/${c.name}`)).toEqual({
        status: c.step.status,
        parts: ['answer', ...(c.step.follow ? ['job'] : []), ...(write ? ['audit'] : [])],
      });
    }
    expect(expected.has(`${s.name}/host`)).toBe(s.reads === undefined);
    expect(expected.has(`${s.name}/events`)).toBe(s.reads !== false);
  }
  expect(expected.get('healthy/host')).toEqual({ status: 200, parts: ['answer'] });
  expect(expected.get('gpu-xid/host')).toEqual({
    status: 200,
    parts: ['answer'],
    names: { ssh_check_gpu_nvidia: /Xid/ },
  });
  expect(expected.get('bmc/host')).toEqual({
    status: 200,
    parts: ['answer'],
    names: { check_bmc: /Could not read Systems|no answer from/ },
  });
  expect(expected.get('starting-events/events')).toEqual({
    parts: ['events'],
    events: ['Error', 'Action'],
  });
  expect(expected.get('healthy/events')).toEqual({ parts: ['events'], events: [] });
  expect(expected.get('healthy/hosts')).toEqual({ status: 200, parts: ['answer'], listed: true });
  expect(expected.get('healthy/summary')).toEqual({ status: 200, parts: ['answer'], listed: true });
  expect(expected.get('healthy/exporter')).toEqual({ parts: ['series'] });
});
