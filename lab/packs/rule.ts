// The rule that colors a host on the federator's map, which BBUI copies (src/data/rules.ts): what the
// page's own code answers, beside what BBUI's does.
import vm from 'node:vm';

const STATES = ['maintenance', 'error', 'unknown', 'ok'];
/** Every set of states that the packs can give a host, the empty one included. */
const SETS = Array.from({ length: 2 ** STATES.length }, (_, bits) =>
  STATES.filter((_state, i) => (bits & (1 << i)) !== 0)
);
/** In seconds: data is old past three refresh periods. */
const AGES = [0, 90, 91];
const REFRESH = 30;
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
 * What the rule of the federator's page answers: a line for each of the 16 sets of states, and one
 * for data 0, 90 and 91 s old at a refresh of 30 s. Throws with the name of what it does not find.
 * The page is trusted as the packs' other code is: node:vm confines nothing, the runner's container
 * does.
 */
export function answersOf(page: string, script: string): string[] {
  // Any time does: the page's clock is fixed at it.
  const now = 1_800_000_000;
  // The answers are computed inside, where the limit holds, and come out as text.
  const code = `
    ${cut(page, 'HOST_STATES')}
    ${cut(page, 'hostState')}
    ${cut(script, 'isStale')}
    JSON.stringify([
      ...${JSON.stringify(SETS)}.map((set) => (set.join(' + ') || 'none') + ': ' + hostState(set)),
      ...${JSON.stringify(AGES)}.map(
        (age) =>
          age + ' s old, read every ${REFRESH} s: ' +
          (isStale(${now} - age, ${REFRESH}) ? 'old' : 'fresh')
      ),
    ])`;
  const context = vm.createContext({ Date: { now: () => now * 1000 } });
  return JSON.parse(vm.runInContext(code, context, { timeout: LIMIT_MS }) as string) as string[];
}

/** The same 19 lines as BBUI has them: rule.test.ts holds them to src/data/rules.ts. */
export const BBUI_ANSWERS: readonly string[] = [
  'none: unknown',
  'maintenance: maintenance',
  'error: error',
  'maintenance + error: maintenance',
  'unknown: unknown',
  'maintenance + unknown: maintenance',
  'error + unknown: error',
  'maintenance + error + unknown: maintenance',
  'ok: ok',
  'maintenance + ok: maintenance',
  'error + ok: error',
  'maintenance + error + ok: maintenance',
  'unknown + ok: unknown',
  'maintenance + unknown + ok: maintenance',
  'error + unknown + ok: error',
  'maintenance + error + unknown + ok: maintenance',
  '0 s old, read every 30 s: fresh',
  '90 s old, read every 30 s: fresh',
  '91 s old, read every 30 s: old',
];
