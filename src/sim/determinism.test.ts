// @vitest-environment node
// The simulator is deterministic: no real clock, no real timer and no real randomness in src/sim/,
// except in index.ts, which holds the real clock. eslint.config.js enforces it; these cases lint
// sample code through the repository's own config to prove the rule bites there and nowhere else.
import { ESLint, type Linter } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** The no-restricted-* problems the code raises when it sits at `filePath`. */
async function restrictions(filePath: string, code: string): Promise<Linter.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId?.startsWith('no-restricted-'));
}

// What each message names instead: the world's clock, scheduler, time or seeded generator.
const CLOCK = "the world's clock";
const TIMER = "the world's scheduler";
const TIME = "the world's time";
const DRAW = "the world's seeded generator";
const UUID = 'uuid() in src/sim/rng.ts';

/** Each form: its name, sample code, the rule that refuses it and what its message points to. */
const SAMPLES: [string, string, string, string][] = [
  ['Date.now', 'export const at = Date.now();\n', 'no-restricted-properties', CLOCK],
  ['Math.random', 'export const draw = Math.random();\n', 'no-restricted-properties', DRAW],
  ['setTimeout', 'export const t = setTimeout(() => {}, 1);\n', 'no-restricted-globals', TIMER],
  ['setInterval', 'export const t = setInterval(() => {}, 1);\n', 'no-restricted-globals', TIMER],
  [
    'globalThis.setTimeout',
    'export const t = globalThis.setTimeout(() => {}, 1);\n',
    'no-restricted-globals',
    TIMER,
  ],
  [
    'window.setInterval',
    'export const t = window.setInterval(() => {}, 1);\n',
    'no-restricted-globals',
    TIMER,
  ],
  [
    'global.setTimeout',
    'export const t = global.setTimeout(() => {}, 1);\n',
    'no-restricted-globals',
    TIMER,
  ],
  ['new Date()', 'export const at = new Date();\n', 'no-restricted-syntax', TIME],
  [
    'new globalThis.Date()',
    'export const at = new globalThis.Date();\n',
    'no-restricted-syntax',
    TIME,
  ],
  ['Date()', 'export const at = Date();\n', 'no-restricted-syntax', TIME],
  ['window.Date()', 'export const at = window.Date();\n', 'no-restricted-syntax', TIME],
  ['performance.now', 'export const at = performance.now();\n', 'no-restricted-properties', CLOCK],
  ['setImmediate', 'export const t = setImmediate(() => {});\n', 'no-restricted-globals', TIMER],
  ['queueMicrotask', 'queueMicrotask(() => {});\n', 'no-restricted-globals', TIMER],
  [
    'requestAnimationFrame',
    'export const t = requestAnimationFrame(() => {});\n',
    'no-restricted-globals',
    TIMER,
  ],
  [
    'requestIdleCallback',
    'export const t = requestIdleCallback(() => {});\n',
    'no-restricted-globals',
    TIMER,
  ],
  [
    'crypto.getRandomValues',
    'export const draws = crypto.getRandomValues(new Uint32Array(4));\n',
    'no-restricted-properties',
    DRAW,
  ],
  [
    'crypto.randomUUID',
    'export const id = crypto.randomUUID();\n',
    'no-restricted-properties',
    UUID,
  ],
  [
    'globalThis.Date.now',
    'export const at = globalThis.Date.now();\n',
    'no-restricted-syntax',
    CLOCK,
  ],
  [
    'globalThis.Math.random',
    'export const draw = globalThis.Math.random();\n',
    'no-restricted-syntax',
    DRAW,
  ],
  [
    'window.performance.now',
    'export const at = window.performance.now();\n',
    'no-restricted-syntax',
    CLOCK,
  ],
  [
    'self.crypto.randomUUID',
    'export const id = self.crypto.randomUUID();\n',
    'no-restricted-syntax',
    UUID,
  ],
  [
    'global.crypto.getRandomValues',
    'export const draws = global.crypto.getRandomValues(new Uint32Array(4));\n',
    'no-restricted-syntax',
    DRAW,
  ],
];

describe('the simulator determinism lint rule', () => {
  // The first lint loads the whole config, typescript-eslint included: it runs once here, with
  // room for a slow runner, and the cases after it reuse the loaded config.
  beforeAll(async () => {
    await eslint.lintText('', { filePath: 'src/sim/world.ts' });
  }, 30_000);

  it.each(SAMPLES)('refuses %s in a simulator module', async (_name, code, rule, instead) => {
    for (const filePath of ['src/sim/world.ts', 'src/sim/serialize/alerts.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual([rule]);
      expect(found[0].message).toContain(instead);
    }
  });

  it("lets a simulator module format the world's time with new Date(at)", async () => {
    const code = 'export const iso = (at: number) => new Date(at).toISOString();\n';
    expect(await restrictions('src/sim/world.ts', code)).toEqual([]);
  });

  it.each(SAMPLES)(
    'lets index.ts, the tests and the code outside src/sim/ use %s',
    async (_name, code) => {
      for (const filePath of [
        'src/sim/index.ts',
        'src/sim/world.test.ts',
        'src/sim/serialize/alerts.test.ts',
        'src/data/source.ts',
        'server/site.ts',
        'lab/site/main.ts',
      ]) {
        expect(await restrictions(filePath, code), filePath).toEqual([]);
      }
    }
  );
});
