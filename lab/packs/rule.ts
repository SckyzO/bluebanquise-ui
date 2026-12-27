// The rule that colors a host on the federator's map, which BBUI copies (src/data/rules.ts): what the
// page's own code answers, beside what BBUI's does.
import vm from 'node:vm';

const STATES = ['maintenance', 'error', 'unknown', 'ok'];
/**
 * What the packs can say of a host, by the states it holds: every list of up to three, one per pack,
 * in any order and with the same state twice. The rule must not depend on either.
 */
const LISTS = new Map<string, string[][]>([['none', [[]]]]);
for (let lists: string[][] = [[]], packs = 1; packs <= 3; packs += 1) {
  lists = lists.flatMap((list) => STATES.map((state) => [...list, state]));
  for (const list of lists) {
    const held = STATES.filter((state) => list.includes(state)).join(' + ');
    LISTS.set(held, [...(LISTS.get(held) ?? []), list]);
  }
}
/** An age and a refresh period, in seconds: data is old past three periods, whatever the period. */
const AGES = [
  [0, 30],
  [90, 30],
  [91, 30],
  [180, 60],
  [181, 60],
];
const LIMIT_MS = 1000;

/** `const <name> = …;` or `function <name>(…) {…}`, from the start of its line to its end. */
function cut(text: string, name: string): string {
  const found = new RegExp(
    `^(?:const ${name} = [^;]*;|function ${name}\\([\\s\\S]*?^\\})`,
    'm'
  ).exec(text);
  if (found === null) throw new Error(`the federator's page has no ${name} any more`);
  return found[0];
}

/**
 * What the rule of the federator's page answers: its states in order, a line for each set of up to
 * three states, a line for each of AGES, and one for a pack that gives no period. A set whose lists
 * do not all get the same answer has them all: `error or ok`. Throws with the name of what it does
 * not find. The page is trusted as the packs' other code is: node:vm confines nothing, the runner's
 * container does.
 */
export function answersOf(page: string, script: string): string[] {
  // Any time does: the page's clock is fixed at it.
  const now = 1_800_000_000;
  // The answers are computed inside, where the limit holds, and come out as text.
  const code = `
    ${cut(page, 'HOST_STATES')}
    ${cut(page, 'hostState')}
    ${cut(script, 'isStale')}
    const age = (seconds, refresh) => (isStale(${now} - seconds, refresh) ? 'old' : 'fresh');
    JSON.stringify([
      'the states: ' + HOST_STATES.join(', '),
      ...${JSON.stringify([...LISTS])}.map(
        ([held, lists]) =>
          held + ': ' + [...new Set(lists.map((list) => String(hostState(list))))].join(' or ')
      ),
      ...${JSON.stringify(AGES)}.map(
        ([seconds, refresh]) =>
          seconds + ' s old, read every ' + refresh + ' s: ' + age(seconds, refresh)
      ),
      '1000 s old, no period given: ' + age(1000, undefined),
    ])`;
  const context = vm.createContext({ Date: { now: () => now * 1000 } });
  return JSON.parse(vm.runInContext(code, context, { timeout: LIMIT_MS }) as string) as string[];
}

/** The same 22 lines as BBUI has them: rule.test.ts holds them to src/data/rules.ts. */
export const BBUI_ANSWERS: readonly string[] = [
  'the states: maintenance, error, unknown, ok',
  'none: unknown',
  'maintenance: maintenance',
  'error: error',
  'unknown: unknown',
  'ok: ok',
  'maintenance + error: maintenance',
  'maintenance + unknown: maintenance',
  'maintenance + ok: maintenance',
  'error + unknown: error',
  'error + ok: error',
  'unknown + ok: unknown',
  'maintenance + error + unknown: maintenance',
  'maintenance + error + ok: maintenance',
  'maintenance + unknown + ok: maintenance',
  'error + unknown + ok: error',
  '0 s old, read every 30 s: fresh',
  '90 s old, read every 30 s: fresh',
  '91 s old, read every 30 s: old',
  '180 s old, read every 60 s: fresh',
  '181 s old, read every 60 s: old',
  '1000 s old, no period given: fresh',
];
