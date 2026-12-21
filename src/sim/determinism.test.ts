// @vitest-environment node
// The simulator is deterministic: no real clock, no Math.random and no real timer in src/sim/,
// except in index.ts, which holds the real clock. eslint.config.js enforces it; these cases lint
// sample code through the repository's own config to prove the rule bites there and nowhere else.
import { ESLint } from 'eslint';
import { beforeAll, describe, expect, it } from 'vitest';

const eslint = new ESLint();

/** The no-restricted-* rules the code breaks when it sits at `filePath`. */
async function restrictions(filePath: string, code: string): Promise<(string | null)[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.map((m) => m.ruleId).filter((id) => id?.startsWith('no-restricted-'));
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
];

describe('the simulator determinism lint rule', () => {
  // The first lint loads the whole config, typescript-eslint included: it runs once here, with
  // room for a slow runner, and the cases after it reuse the loaded config.
  beforeAll(async () => {
    await eslint.lintText('', { filePath: 'src/sim/world.ts' });
  }, 30_000);

  it.each(SAMPLES)('refuses %s in a simulator module', async (_name, code, rule) => {
    expect(await restrictions('src/sim/world.ts', code)).toEqual([rule]);
    expect(await restrictions('src/sim/serialize/alerts.ts', code)).toEqual([rule]);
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
