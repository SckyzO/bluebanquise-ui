// @vitest-environment node
// The simulator is deterministic: no real clock, no real timer, no real randomness and no Node
// built-in module in src/sim/, except in index.ts, which holds the real clock, and in src/store/,
// which also imports from src/data/ only, and vitest in contract.ts alone. eslint.config.js enforces
// it; these cases lint sample code through the repository's own config to prove the rule bites
// there and nowhere else.
import { ESLint, type Linter } from 'eslint';
import { builtinModules } from 'node:module';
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
// The other Node built-ins: the simulator also runs in the browser.
const BUILTIN = 'Node built-in';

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
  // The same APIs from Node's modules, named with or without node:, imported, re-exported or
  // loaded with import().
  [
    "import from 'node:crypto'",
    "import { randomBytes } from 'node:crypto';\nexport const bytes = randomBytes(4);\n",
    'no-restricted-imports',
    DRAW,
  ],
  [
    "import from 'crypto'",
    "import { randomInt } from 'crypto';\nexport const draw = randomInt(6);\n",
    'no-restricted-imports',
    DRAW,
  ],
  [
    "import from 'node:timers'",
    "import { setTimeout } from 'node:timers';\nexport const t = setTimeout(() => {}, 1);\n",
    'no-restricted-imports',
    TIMER,
  ],
  [
    "import from 'timers'",
    "import { setImmediate } from 'timers';\nexport const t = setImmediate(() => {});\n",
    'no-restricted-imports',
    TIMER,
  ],
  [
    "import from 'node:timers/promises'",
    "import { setTimeout as sleep } from 'node:timers/promises';\nexport const later = sleep(1);\n",
    'no-restricted-imports',
    TIMER,
  ],
  [
    "import from 'timers/promises'",
    "import { scheduler } from 'timers/promises';\nexport const later = scheduler.wait(1);\n",
    'no-restricted-imports',
    TIMER,
  ],
  [
    "import from 'node:perf_hooks'",
    "import { performance as perf } from 'node:perf_hooks';\nexport const at = perf.now();\n",
    'no-restricted-imports',
    CLOCK,
  ],
  [
    "import from 'perf_hooks'",
    "import * as hooks from 'perf_hooks';\nexport const at = hooks.performance.now();\n",
    'no-restricted-imports',
    CLOCK,
  ],
  [
    "export from 'node:crypto'",
    "export { randomUUID } from 'node:crypto';\n",
    'no-restricted-imports',
    DRAW,
  ],
  ["export * from 'node:timers'", "export * from 'node:timers';\n", 'no-restricted-imports', TIMER],
  [
    "import('node:perf_hooks')",
    "export const hooks = import('node:perf_hooks');\n",
    'no-restricted-syntax',
    CLOCK,
  ],
  ["import('crypto')", "export const lib = import('crypto');\n", 'no-restricted-syntax', DRAW],
  // Node's process clock and scheduling, on the global process or imported from its module.
  ['process.hrtime', 'export const at = process.hrtime();\n', 'no-restricted-properties', CLOCK],
  [
    'process.hrtime.bigint',
    'export const at = process.hrtime.bigint();\n',
    'no-restricted-properties',
    CLOCK,
  ],
  [
    'const { hrtime } = process',
    'const { hrtime } = process;\nexport const at = hrtime();\n',
    'no-restricted-properties',
    CLOCK,
  ],
  ['process.uptime', 'export const up = process.uptime();\n', 'no-restricted-properties', CLOCK],
  ['process.nextTick', 'process.nextTick(() => {});\n', 'no-restricted-properties', TIMER],
  [
    'globalThis.process.hrtime',
    'export const at = globalThis.process.hrtime();\n',
    'no-restricted-syntax',
    CLOCK,
  ],
  [
    'globalThis.process.hrtime.bigint',
    'export const at = globalThis.process.hrtime.bigint();\n',
    'no-restricted-syntax',
    CLOCK,
  ],
  [
    'globalThis.process.uptime',
    'export const up = globalThis.process.uptime();\n',
    'no-restricted-syntax',
    CLOCK,
  ],
  [
    'globalThis.process.nextTick',
    'globalThis.process.nextTick(() => {});\n',
    'no-restricted-syntax',
    TIMER,
  ],
  [
    "import from 'node:process'",
    "import { hrtime, nextTick } from 'node:process';\nexport const at = hrtime();\nnextTick(() => {});\n",
    'no-restricted-imports',
    CLOCK,
  ],
  [
    "import from 'process'",
    "import proc from 'process';\nproc.nextTick(() => {});\n",
    'no-restricted-imports',
    TIMER,
  ],
  // Every other Node built-in, and process.getBuiltinModule, which loads one without an import.
  [
    "import from 'node:os'",
    "import os from 'node:os';\nexport const up = os.uptime();\n",
    'no-restricted-imports',
    BUILTIN,
  ],
  [
    "import from 'fs'",
    "import { readFileSync } from 'fs';\nexport const text = readFileSync('x', 'utf8');\n",
    'no-restricted-imports',
    BUILTIN,
  ],
  [
    "import from 'node:sqlite'",
    "import { DatabaseSync } from 'node:sqlite';\nexport const db = new DatabaseSync(':memory:');\n",
    'no-restricted-imports',
    BUILTIN,
  ],
  ["export * from 'node:os'", "export * from 'node:os';\n", 'no-restricted-imports', BUILTIN],
  [
    "import('node:fs/promises')",
    "export const fs = import('node:fs/promises');\n",
    'no-restricted-syntax',
    BUILTIN,
  ],
  ["import('os')", "export const os = import('os');\n", 'no-restricted-syntax', BUILTIN],
  [
    'process.getBuiltinModule',
    "export const lib = process.getBuiltinModule('node:crypto');\n",
    'no-restricted-properties',
    BUILTIN,
  ],
  [
    'const { getBuiltinModule } = process',
    "const { getBuiltinModule } = process;\nexport const lib = getBuiltinModule('node:os');\n",
    'no-restricted-properties',
    BUILTIN,
  ],
  [
    'globalThis.process.getBuiltinModule',
    "export const lib = globalThis.process.getBuiltinModule('node:os');\n",
    'no-restricted-syntax',
    BUILTIN,
  ],
];

// Every name Node gives its built-ins: the bare name and the node: one, or the node: one alone for
// the modules that exist only under it (node:test, node:sqlite and others).
const BUILTIN_NAMES = builtinModules.flatMap((name) =>
  name.startsWith('node:') ? [name] : [name, `node:${name}`]
);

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

  it.each([
    ['imported', (name: string) => `import '${name}';`, 'no-restricted-imports'],
    ['loaded with import()', (name: string) => `void import('${name}');`, 'no-restricted-syntax'],
  ])('refuses every Node built-in %s in a simulator module', async (_how, line, rule) => {
    const code = BUILTIN_NAMES.map(line).join('\n') + '\n';
    const found = await restrictions('src/sim/world.ts', code);
    // One problem per line, from the expected rule, on every line.
    expect(found.map((m) => m.ruleId)).toEqual(BUILTIN_NAMES.map(() => rule));
    expect(found.map((m) => m.line)).toEqual(BUILTIN_NAMES.map((_name, i) => i + 1));
  });

  it('lets a simulator module import its own modules and packages', async () => {
    const code =
      "import { mulberry32 } from './rng';\nimport { os } from './os';\nimport path from 'path-browserify';\nexport const all = [mulberry32, os, path];\n";
    expect(await restrictions('src/sim/world.ts', code)).toEqual([]);
  });

  it("lets a simulator module format the world's time with new Date(at)", async () => {
    const code = 'export const iso = (at: number) => new Date(at).toISOString();\n';
    expect(await restrictions('src/sim/world.ts', code)).toEqual([]);
  });

  // The simulator block's no-restricted-imports replaces the src/** block's options for its files:
  // the fixtures pattern must still hold there.
  it('still refuses a fixtures import in the simulator', async () => {
    const code =
      "import { hosts } from '../data/fixtures/hosts';\nexport const first = hosts[0];\n";
    for (const filePath of [
      'src/sim/world.ts',
      'src/sim/serialize/alerts.ts',
      'src/sim/index.ts',
    ]) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual(['no-restricted-imports']);
      expect(found[0].message).toContain('Fixtures are for tests only.');
    }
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

describe('the store determinism lint rule', () => {
  beforeAll(async () => {
    await eslint.lintText('', { filePath: 'src/store/claims.ts' });
  }, 30_000);

  it.each(SAMPLES)('refuses %s in a store module', async (_name, code, rule, instead) => {
    for (const filePath of ['src/store/claims.ts', 'src/store/contract.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual([rule]);
      expect(found[0].message).toContain(instead);
    }
  });

  it.each([
    ['imported', (name: string) => `import '${name}';`, 'no-restricted-imports'],
    ['loaded with import()', (name: string) => `void import('${name}');`, 'no-restricted-syntax'],
  ])('refuses every Node built-in %s in a store module', async (_how, line, rule) => {
    const code = BUILTIN_NAMES.map(line).join('\n') + '\n';
    const found = await restrictions('src/store/claims.ts', code);
    expect(found.map((m) => m.ruleId)).toEqual(BUILTIN_NAMES.map(() => rule));
    expect(found.map((m) => m.line)).toEqual(BUILTIN_NAMES.map((_name, i) => i + 1));
  });

  it('still refuses a fixtures import in a store module', async () => {
    const code =
      "import { hosts } from '../data/fixtures/hosts';\nexport const first = hosts[0];\n";
    const found = await restrictions('src/store/claims.ts', code);
    expect(found.map((m) => m.ruleId)).toEqual(['no-restricted-imports']);
    expect(found[0].message).toContain('Fixtures are for tests only.');
  });

  it.each(SAMPLES)("lets the store's tests use %s", async (_name, code) => {
    expect(await restrictions('src/store/claims.test.ts', code)).toEqual([]);
  });

  it('lets a store module format a time it is given', async () => {
    const code = 'export const iso = (at: number) => new Date(at).toISOString();\n';
    expect(await restrictions('src/store/board.ts', code)).toEqual([]);
  });

  // contract.ts has a block of its own: it must refuse the same imports.
  it.each([
    "import { host } from '../sim/world';\nexport const h = host;\n",
    // The folder: src/sim/index.ts, which holds the real clock and timers.
    "import { createSimulatorSource } from '../sim';\nexport const s = createSimulatorSource;\n",
    "import { roles } from '../app/roles';\nexport const r = roles;\n",
    "import { routes } from '../app';\nexport const r = routes;\n",
    "import { style } from '../components/nodeMapStyle';\nexport const s = style;\n",
    "import { Card } from '../components';\nexport const c = Card;\n",
    "import { page } from '../pages/Operations';\nexport const p = page;\n",
    "import { Overview } from '../pages';\nexport const o = Overview;\n",
    "import { root } from '../main';\nexport const r = root;\n",
    "import { readSettings } from '../../server/settings';\nexport const s = readSettings;\n",
    "import { useState } from 'react';\nexport const u = useState;\n",
    "import { jsx } from 'react/jsx-runtime';\nexport const j = jsx;\n",
    "import { createRoot } from 'react-dom/client';\nexport const c = createRoot;\n",
    "import { Button } from '@sckyzo/cosmos-react';\nexport const b = Button;\n",
    // Anything but src/data/ and the store: the UI's settings, a package, vitest's other entries.
    "import { useConfig } from '../config';\nexport const c = useConfig;\n",
    "import { LineChart } from 'recharts';\nexport const l = LineChart;\n",
    "import { defineConfig } from 'vitest/config';\nexport const d = defineConfig;\n",
    // Out of src/data/ again through `..`, and src/data/ named in another case.
    "import { host } from '../data/../sim/world';\nexport const h = host;\n",
    "import * as src from '../data/..';\nexport const s = src;\n",
    "import { fold } from '../DATA/nodeset';\nexport const f = fold;\n",
  ])('refuses %s in a store module', async (code) => {
    for (const filePath of ['src/store/board.ts', 'src/store/contract.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual(['no-restricted-imports']);
      expect(found[0].message).toContain('src/store/ imports from src/data/ only');
    }
  });

  it.each([
    "import { describe } from 'vitest';\nexport const d = describe;\n",
    // The contract suite itself, which imports vitest.
    "import { storeContract } from './contract';\nexport const s = storeContract;\n",
    "import { storeContract } from './contract.js';\nexport const s = storeContract;\n",
  ])('refuses %s in a store module but the contract suite', async (code) => {
    for (const filePath of ['src/store/claims.ts', 'src/store/board.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual(['no-restricted-imports']);
      expect(found[0].message).toContain('src/store/ imports vitest in contract.ts only');
    }
  });

  // The modules of src/data/ that load React: the server would take it with them.
  it.each([
    "import { useSource } from '../data/source';\nexport const u = useSource;\n",
    "import { useRangeQuery } from '../data/useRangeQuery';\nexport const u = useRangeQuery;\n",
    "import { useGpuQuery } from '../data/useGpuQuery';\nexport const u = useGpuQuery;\n",
  ])('refuses %s in a store module, which takes only types there', async (code) => {
    for (const filePath of ['src/store/board.ts', 'src/store/contract.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual(['no-restricted-imports']);
      expect(found[0].message).toContain('takes only types from');
    }
  });

  // no-restricted-imports does not check import(), which would load any of them.
  it('refuses import() in a store module', async () => {
    const code = "export const l = () => import('../data/nodeset');\n";
    for (const filePath of ['src/store/board.ts', 'src/store/contract.ts']) {
      const found = await restrictions(filePath, code);
      expect(
        found.map((m) => m.ruleId),
        filePath
      ).toEqual(['no-restricted-syntax']);
      expect(found[0].message).toContain('src/store/ loads nothing on demand');
    }
  });

  it('lets a store module import src/data/ and the store', async () => {
    const code =
      "import { fold } from '../data/nodeset';\nimport { planSuffix } from '../data/validate';\nimport type { Identity } from '../data/source';\nimport { PLAN_USER } from './plans';\nexport const all = [fold, planSuffix, PLAN_USER];\nexport type Who = Identity;\n";
    expect(await restrictions('src/store/claims.ts', code)).toEqual([]);
  });

  it('lets the contract suite import src/data/ and vitest', async () => {
    const code =
      "import { fold } from '../data/nodeset';\nimport type { Identity } from '../data/source';\nimport { describe } from 'vitest';\nexport const all = [fold, describe];\nexport type Who = Identity;\n";
    expect(await restrictions('src/store/contract.ts', code)).toEqual([]);
  });
});
