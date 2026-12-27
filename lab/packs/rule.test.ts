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

const STATES: PackState[] = ['maintenance', 'error', 'unknown', 'ok'];

describe("BBUI's answers", () => {
  const answerTo = (asked: string): string => {
    // The most important first: each state wins over those after it.
    if (asked === 'the states') {
      return [...STATES].sort((a, b) => (fedState([a, b]) === a ? -1 : 1)).join(', ');
    }
    const old = /^(\d+) s old, (?:read every (\d+) s|no period given)$/.exec(asked);
    if (old !== null) {
      const now = Date.UTC(2026, 11, 11);
      // BBUI's type wants a period, but a pack may give none.
      const refresh = (old[2] === undefined ? undefined : Number(old[2])) as number;
      return isStale(now - Number(old[1]) * 1000, refresh, now) ? 'old' : 'fresh';
    }
    if (asked === 'none') return fedState([]);
    const held = asked.split(' + ') as PackState[];
    // Three packs say these states: in any order, some of them twice.
    const lists = held.flatMap((a) => held.flatMap((b) => held.map((c) => [a, b, c])));
    const whole = lists.filter((list) => held.every((state) => list.includes(state)));
    return [...new Set([held, ...whole].map(fedState))].join(' or ');
  };

  it('are those of its own rule', () => {
    const asked = BBUI_ANSWERS.map((line) => line.slice(0, line.lastIndexOf(': ')));
    expect(asked.map((one) => `${one}: ${answerTo(one)}`)).toEqual(BBUI_ANSWERS);
  });

  it('cover every set of states that three packs can give', () => {
    const sets = BBUI_ANSWERS.slice(1, 16).map((line) => line.split(': ')[0].split(' + '));
    expect(new Set(sets.map((set) => [...set].sort().join())).size).toBe(15);
    expect([...new Set(sets.flat())].sort()).toEqual(['none', ...STATES].sort());
  });
});

describe('answersOf', () => {
  it('gives the same lines as BBUI for the same rule', () => {
    expect(answersOf(page(ORDER), script('3'))).toEqual(BBUI_ANSWERS);
  });

  it('takes the rule from the text', () => {
    const answers = answersOf(page("'ok', 'maintenance', 'error', 'unknown'"), script('2'));
    expect(answers).toContain('the states: ok, maintenance, error, unknown');
    expect(answers).toContain('error + ok: ok');
    expect(answers).toContain('90 s old, read every 30 s: old');
  });

  // Each of these gives BBUI's answers to a question that is too simple.
  it.each([
    ['the first pack wins', page(ORDER, "return states[0] ?? 'unknown';"), script('3')],
    [
      'the state that most packs give wins',
      page(
        ORDER,
        `const count = (one) => states.filter((state) => state === one).length;
  return HOST_STATES.filter(count).sort((a, b) => count(b) - count(a))[0] ?? 'unknown';`
      ),
      script('3'),
    ],
    ['a new state', page(`'silenced', ${ORDER}`), script('3')],
    ['a limit that is a time', page(ORDER), script('3').replace('3 * refresh', '90')],
    [
      'a limit that is a delay after the refresh',
      page(ORDER),
      script('3').replace('3 * refresh', 'refresh + 60'),
    ],
    [
      'data that is old when its pack gives no period',
      page(ORDER),
      script('3').replace('3 * refresh', '3 * (refresh ?? 0)'),
    ],
  ])('sees that the rule has changed: %s', (_change, html, js) => {
    expect(answersOf(html, js)).not.toEqual(BBUI_ANSWERS);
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
