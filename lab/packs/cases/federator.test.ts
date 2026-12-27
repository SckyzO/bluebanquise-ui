import { expect, it } from 'vitest';
import { Client } from '../client.ts';
import { BBUI_ANSWERS } from '../rule.ts';
import { expectedOf, onlyOwnHost, readRule, SITUATIONS } from './federator.ts';

const casesOf = ({ first = [], cases = [] }: (typeof SITUATIONS)[number]) => [...first, ...cases];

it('gives each case one name, which travels in a header', () => {
  const names = SITUATIONS.flatMap((s) => casesOf(s).map((c) => `${s.name}/${c.name}`));
  expect(new Set(names).size).toBe(names.length);
  for (const name of names) expect(name).toMatch(/^[a-z0-9-]+\/[a-z0-9-]+$/);
});

it('asks about the host of the same name on both sides', () => {
  // Their groups and their addresses are compared by value.
  expect(SITUATIONS.map(({ name, real, lab }) => [name, real.host, lab.host])).toEqual([
    ['compute', 'c001', 'c001'],
    ['gpu', 'g001', 'g001'],
    ['management', 'mg1', 'mg1'],
    ['protocol', 'c001', 'c001'],
    // Last: a page that has changed stops what follows.
    ['page', 'c001', 'c001'],
  ]);
});

it("expects every case: the AUDIT line of each write, or none, and the case's host in each list", () => {
  const expected = expectedOf(SITUATIONS);
  for (const s of SITUATIONS) {
    for (const c of casesOf(s)) {
      const { method, status, keep } = c.step;
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      expect(expected.get(`${s.name}/${c.name}`), `${s.name}/${c.name}`).toEqual({
        status,
        parts: write ? ['answer', 'audit'] : ['answer'],
        ...(keep && { listed: true }),
      });
    }
  }
  expect(expected.get('compute/hosts')).toEqual({ status: 200, parts: ['answer'], listed: true });
  expect(expected.get('page/rule')).toEqual({ parts: ['answer'] });
  expect(expected.get('protocol/hosts-form')).toEqual({ status: 415, parts: ['answer', 'audit'] });
});

it("keeps the case's host of the list, and says whether the names came sorted", () => {
  const [a, b] = [{ host: 'a' }, { host: 'b' }];
  expect(onlyOwnHost({ hosts: [b, a] }, 'a')).toEqual({ hosts: [a], sorted: false });
  expect(onlyOwnHost({ hosts: [a, b] }, 'a')).toEqual({ hosts: [a], sorted: true });
  // A field that upstream adds is still seen.
  expect(onlyOwnHost({ hosts: [a], more: 1 }, 'a')).toEqual({ hosts: [a], sorted: true, more: 1 });
});

it("records the rule once, in a situation of its own: BBUI's answers on the lab's side", async () => {
  const client = new Client('lab', 'http://nowhere.invalid');
  for (const situation of SITUATIONS) await readRule(client, situation, situation.lab.host);
  expect(client.seen).toEqual([
    { case: 'page/rule', part: 'answer', host: 'c001', body: { state: BBUI_ANSWERS } },
  ]);
});
