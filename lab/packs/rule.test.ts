import { describe, expect, it } from 'vitest';
import { fedState, isStale } from '../../src/data/rules.ts';
import type { PackState } from '../../src/data/wire.ts';
import { answersOf, BBUI_ANSWERS } from './rule.ts';

// Written here, not taken from upstream: what counts is that the text decides.
const page = (
  order: string,
  body = "return HOST_STATES.find((one) => states.includes(one)) ?? 'unknown';"
) => `<html>
<script>
const before = 1;
const HOST_STATES = [${order}];

function hostState(states) {
  ${body}
}
function after() {}
</script>`;
const script = (limit: string) => `function before() {
}
function isStale(asOf, refresh) {
  return Date.now() / 1000 - asOf > ${limit} * refresh;
}
`;
const ORDER = "'maintenance', 'error', 'unknown', 'ok'";

describe("BBUI's answers", () => {
  it('are those of its own rule', () => {
    const lines = BBUI_ANSWERS.map((line) => {
      const [asked] = line.split(': ');
      const old = /^(\d+) s old, read every (\d+) s$/.exec(asked);
      if (old !== null) {
        const [age, refresh] = [Number(old[1]), Number(old[2])];
        const now = Date.UTC(2026, 11, 11);
        return `${asked}: ${isStale(now - age * 1000, refresh, now) ? 'old' : 'fresh'}`;
      }
      const states = asked === 'none' ? [] : (asked.split(' + ') as PackState[]);
      return `${asked}: ${fedState(states)}`;
    });
    expect(lines).toEqual(BBUI_ANSWERS);
  });

  it('cover every set of states, and the limit of old data', () => {
    expect(new Set(BBUI_ANSWERS).size).toBe(19);
    const sets = BBUI_ANSWERS.slice(0, 16).map((line) => line.split(': ')[0].split(' + '));
    const known = ['error', 'maintenance', 'ok', 'unknown'];
    expect([...new Set(sets.flat())].sort()).toEqual([
      ...known.slice(0, 2),
      'none',
      ...known.slice(2),
    ]);
    expect(new Set(sets.map((set) => [...set].sort().join())).size).toBe(16);
    expect(BBUI_ANSWERS.slice(16)).toEqual([
      '0 s old, read every 30 s: fresh',
      '90 s old, read every 30 s: fresh',
      '91 s old, read every 30 s: old',
    ]);
  });
});

describe('answersOf', () => {
  it('gives the same lines as BBUI for the same rule', () => {
    expect(answersOf(page(ORDER), script('3'))).toEqual(BBUI_ANSWERS);
  });

  it('takes the rule from the text', () => {
    const answers = answersOf(page("'ok', 'maintenance', 'error', 'unknown'"), script('2'));
    expect(answers).toContain('error + ok: ok');
    expect(answers).toContain('90 s old, read every 30 s: old');
  });

  it('gives up on a rule that never ends', () => {
    const start = Date.now();
    expect(() => answersOf(page(ORDER, 'while (true) {}'), script('3'))).toThrow(/timed out/);
    expect(Date.now() - start).toBeLessThan(4000);
  });

  it.each([
    ['HOST_STATES', page(ORDER).replace('const HOST_STATES', 'const STATES'), script('3')],
    ['hostState', page(ORDER).replace('function hostState', 'function stateOf'), script('3')],
    ['isStale', page(ORDER), script('3').replace('function isStale', 'function isOld')],
  ])('names %s when it is not there any more', (name, html, js) => {
    expect(() => answersOf(html, js)).toThrow(`the federator's page has no ${name} any more`);
  });
});
