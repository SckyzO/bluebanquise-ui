// @vitest-environment node
// The simulator is deterministic: no real clock, no real timer and no real randomness in src/sim/,
// except in index.ts, which holds the real clock. eslint.config.js enforces it; these cases lint
// sample code through the repository's own config to prove the rule bites there and nowhere else.
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** The no-restricted-* problems the code raises when it sits at `filePath`. */
async function restrictions(filePath: string, code: string): Promise<ESLint.LintMessage[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId?.startsWith('no-restricted-'));
}

const SAMPLES: [string, string, string][] = [
  ['Date.now', 'export const at = Date.now();\n', 'no-restricted-properties'],
  ['Math.random', 'export const draw = Math.random();\n', 'no-restricted-properties'],
  ['setTimeout', 'export const t = setTimeout(() => {}, 1);\n', 'no-restricted-globals'],
  ['setInterval', 'export const t = setInterval(() => {}, 1);\n', 'no-restricted-globals'],
  [
    'globalThis.setTimeout',
    'export const t = globalThis.setTimeout(() => {}, 1);\n',
    'no-restricted-globals',
  ],
  [
    'window.setInterval',
    'export const t = window.setInterval(() => {}, 1);\n',
    'no-restricted-globals',
  ],
  [
    'global.setTimeout',
    'export const t = global.setTimeout(() => {}, 1);\n',
    'no-restricted-globals',
  ],
  ['new Date()', 'export const at = new Date();\n', 'no-restricted-syntax'],
  ['new globalThis.Date()', 'export const at = new globalThis.Date();\n', 'no-restricted-syntax'],
  ['Date()', 'export const at = Date();\n', 'no-restricted-syntax'],
  ['performance.now', 'export const at = performance.now();\n', 'no-restricted-properties'],
  ['setImmediate', 'export const t = setImmediate(() => {});\n', 'no-restricted-globals'],
  ['queueMicrotask', 'queueMicrotask(() => {});\n', 'no-restricted-globals'],
  [
    'requestAnimationFrame',
    'export const t = requestAnimationFrame(() => {});\n',
    'no-restricted-globals',
  ],
  [
    'requestIdleCallback',
    'export const t = requestIdleCallback(() => {});\n',
    'no-restricted-globals',
  ],
  [
    'crypto.getRandomValues',
    'export const draws = crypto.getRandomValues(new Uint32Array(4));\n',
    'no-restricted-properties',
  ],
  ['crypto.randomUUID', 'export const id = crypto.randomUUID();\n', 'no-restricted-properties'],
  ['globalThis.Date.now', 'export const at = globalThis.Date.now();\n', 'no-restricted-syntax'],
  [
    'globalThis.Math.random',
    'export const draw = globalThis.Math.random();\n',
    'no-restricted-syntax',
  ],
  [
    'window.performance.now',
    'export const at = window.performance.now();\n',
    'no-restricted-syntax',
  ],
  [
    'self.crypto.randomUUID',
    'export const id = self.crypto.randomUUID();\n',
    'no-restricted-syntax',
  ],
  [
    'global.crypto.getRandomValues',
    'export const draws = global.crypto.getRandomValues(new Uint32Array(4));\n',
    'no-restricted-syntax',
  ],
];

describe('the simulator determinism lint rule', () => {
  // The first lint loads the whole config, typescript-eslint included: it runs once here, with
  // room for a slow runner, and the cases after it reuse the loaded config.
  beforeAll(async () => {
    await eslint.lintText('', { filePath: 'src/sim/world.ts' });
  }, 30_000);

  it.each(SAMPLES)('refuses %s in a simulator module', async (_name, code, rule) => {
    for (const filePath of ['src/sim/world.ts', 'src/sim/serialize/alerts.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual([rule]);
      // Each entry names what the simulator uses instead, never the rule's default message.
      expect(found[0].message).toMatch(/the world's/);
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
