import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import { builtinModules } from 'node:module';

// Only the tests import fixtures. The src/** block below refuses them elsewhere, and the simulator
// block repeats the pattern.
const FIXTURES_FOR_TESTS = { group: ['**/fixtures/**'], message: 'Fixtures are for tests only.' };

// A live site never loads the simulator: only the demo's own module does, and the rest of src/ knows
// its types alone. The blocks below refuse its imports, and its import(), which
// no-restricted-imports does not check.
const DEMO_ONLY =
  'Only src/app/startDemo.ts loads the simulator: a live site never does. Import its types with import type.';
const SIM_FOLDER = '^\\.{1,2}/(?:.*/)?sim(?:/|$)';
const SIM_FOR_DEMO = { regex: SIM_FOLDER, allowTypeImports: true, message: DEMO_ONLY };
const SIM_ON_DEMAND = {
  selector: `ImportExpression[source.value=/${SIM_FOLDER.replaceAll('/', '\\/')}/]`,
  message: DEMO_ONLY,
};

// Every drawer has the same widths, head, foot, focus and slide: src/components/AppDrawer.tsx draws them.
const ONE_FRAME = {
  name: '@sckyzo/cosmos-react',
  importNames: ['Drawer'],
  message:
    'Draw it with AppDrawer, in src/components/AppDrawer.tsx: every drawer has the same frame.',
};

// Every page has the same head: one size, one order, one filled button at most.
const ONE_HEAD = {
  name: '@sckyzo/cosmos-react',
  importNames: ['PageHeader'],
  message: 'Draw it with PageHead, in src/components/PageHead.tsx: every page has the same head.',
};

// The simulator is deterministic: it runs on the world's clock, scheduler and seeded draws.
// src/store/ is held to the same rules: its rules take now as an argument.
const REAL_CLOCK =
  "Read the world's clock: only src/sim/index.ts reads the real one. src/store/ takes now as an argument.";
const REAL_TIMER =
  "Use the world's scheduler: only src/sim/index.ts holds real timers. src/store/ starts none.";
const REAL_DRAW = "Draw from the world's seeded generator (src/sim/rng.ts). src/store/ draws none.";
const NODE_BUILTIN =
  'Load no Node built-in module: the simulator and src/store/ also run in the browser.';
// The store is shared with the server, which imports it as it is.
const STORE_LAYERS = 'src/store/ imports from src/data/ only: the server imports it as it is.';
const STORE_VITEST =
  'src/store/ imports vitest in contract.ts only, the suite every store runs: the server imports the rest as it is.';
// Global objects: code can reach any global through globalThis, window, self or Node's global.
const GLOBAL_OBJECTS = ['globalThis', 'window', 'self', 'global'];
const GLOBAL_OBJECT = `/^(?:${GLOBAL_OBJECTS.join('|')})$/`;
// The members the simulator may not read. no-restricted-properties refuses them on a bare object,
// and no-restricted-syntax through a global object, which no-restricted-properties does not match.
const SIM_MEMBERS = [
  { object: 'Date', property: 'now', message: REAL_CLOCK },
  { object: 'performance', property: 'now', message: REAL_CLOCK },
  { object: 'Math', property: 'random', message: REAL_DRAW },
  { object: 'crypto', property: 'getRandomValues', message: REAL_DRAW },
  {
    object: 'crypto',
    property: 'randomUUID',
    message:
      "Draw it from the world's seeded generator: uuid() in src/sim/rng.ts. src/store/ draws none.",
  },
  // process.hrtime also covers process.hrtime.bigint.
  { object: 'process', property: 'hrtime', message: REAL_CLOCK },
  { object: 'process', property: 'uptime', message: REAL_CLOCK },
  { object: 'process', property: 'nextTick', message: REAL_TIMER },
  // It loads a built-in module without an import.
  { object: 'process', property: 'getBuiltinModule', message: NODE_BUILTIN },
];
const SIM_TIMERS = [
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
];
// The simulator imports no Node built-in module. These ones hand out the same clock, timers and
// draws under other names: their message says what to use instead.
const SIM_MODULE_MESSAGES = {
  crypto: REAL_DRAW,
  perf_hooks: REAL_CLOCK,
  process:
    "Read the world's clock and use the world's scheduler: only src/sim/index.ts holds the real ones.",
  timers: REAL_TIMER,
  'timers/promises': REAL_TIMER,
};
// Every Node built-in, by its bare name and its node: name, or by its node: name alone for the
// modules that exist only under it (node:test, node:sqlite and others). The list is the one of the
// Node that runs ESLint: the dev image's for make lint and CI, maybe an older one in an editor.
const SIM_MODULES = builtinModules.flatMap((name) => {
  const message = SIM_MODULE_MESSAGES[name] ?? NODE_BUILTIN;
  const names = name.startsWith('node:') ? [name] : [name, `node:${name}`];
  return names.map((importName) => ({ name: importName, message }));
});
// A call or new whose callee is Date itself, named bare or reached through a global object.
const DATE_CALLEE = `:is([callee.name='Date'], [callee.object.name=${GLOBAL_OBJECT}][callee.property.name='Date'])`;
// A text as a regular expression that matches it as it is.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The simulator's no-restricted-syntax, which src/store/ takes too.
const SIM_SYNTAX = [
  ...SIM_MEMBERS.map(({ object, property, message }) => ({
    selector: `MemberExpression[object.object.name=${GLOBAL_OBJECT}][object.property.name='${object}'][property.name='${property}']`,
    message,
  })),
  {
    selector: `NewExpression[arguments.length=0]${DATE_CALLEE}`,
    message:
      "Pass the world's time, as in new Date(w.now), or in src/store/ the now it is given: with no argument it reads the real clock.",
  },
  {
    selector: `CallExpression${DATE_CALLEE}`,
    message: "Format the world's time with new Date(at): Date() reads the real clock.",
  },
  // no-restricted-imports checks static imports and exports only, not import(). The store loads
  // no simulator either: its static imports are refused below.
  SIM_ON_DEMAND,
  ...SIM_MODULES.map(({ name, message }) => ({
    selector: `ImportExpression[source.value='${name}']`,
    message,
  })),
];
// The store loads nothing with import(): no-restricted-imports does not see it, so it would reach
// what the store's static imports may not. SIM_SYNTAX reports the simulator and the built-ins.
const BUILTIN_SOURCE = `^(?:${SIM_MODULES.map(({ name }) => escapeRegex(name)).join('|')})$`;
const STORE_ON_DEMAND = {
  selector: `ImportExpression:not([source.value=/${SIM_FOLDER.replaceAll('/', '\\/')}/]):not([source.value=/${BUILTIN_SOURCE.replaceAll('/', '\\/')}/])`,
  message: 'src/store/ loads nothing on demand: the server imports it as it is.',
};
// What src/store/ may import: src/data/ and its own modules, with no `..` segment after them.
// Everything else is refused, but the Node built-ins, which the paths refuse with their own
// message, and vitest, which each store block refuses or allows. Case-sensitive: the import must
// name the folder as it is.
const STORE_ONLY = {
  regex: `^(?!(?:\\.\\./data/|\\./)(?!(?:.*/)?\\.\\.(?:/|$))|(?:${SIM_MODULES.map(({ name }) => escapeRegex(name)).join('|')})$|vitest$)`,
  caseSensitive: true,
  message: STORE_LAYERS,
};
// The modules of src/data/ that load React: src/data/source.ts and the hooks.
const STORE_TYPES_ONLY = {
  regex: '^\\.\\./data/(?:source|use[A-Z][^/]*)(?:\\.[jt]sx?)?$',
  // Without it, use[A-Z] would also match a module such as users.
  caseSensitive: true,
  allowTypeImports: true,
  message:
    'src/store/ takes only types from src/data/source.ts and the hooks: they load React, which the server does not.',
};
const STORE_PATTERNS = [FIXTURES_FOR_TESTS, STORE_ONLY, STORE_TYPES_ONLY];
// The contract suite imports vitest: a store module that imports it takes vitest with it.
const CONTRACT_SUITE = {
  regex: '^\\./contract(?:\\.[cm]?[jt]s)?$',
  caseSensitive: true,
  message: STORE_VITEST,
};

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '.cache/**',
      'docs/**',
      '.superpowers/**',
      '**/dist-server/**',
      '**/dist-lab/**',
      '**/dist-wiki/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{js,mjs,cjs}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { 'react-hooks': reactHooks, 'react-refresh': reactRefresh },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
    },
  },
  {
    // Fixtures are test data, some built from the simulator: no module the app ships reads them.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}', 'src/**/fixtures/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [FIXTURES_FOR_TESTS] }],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/**/*.test.{ts,tsx}', 'src/**/fixtures/**', 'src/sim/**', 'src/app/startDemo.ts'],
    rules: {
      // Flat config replaces a rule's options instead of merging them: repeat the block's above.
      'no-restricted-imports': [
        'error',
        { paths: [ONE_FRAME, ONE_HEAD], patterns: [FIXTURES_FOR_TESTS, SIM_FOR_DEMO] },
      ],
      'no-restricted-syntax': ['error', SIM_ON_DEMAND],
    },
  },
  {
    // The frame itself. Flat config replaces a rule's options: the block's above, without ONE_FRAME.
    files: ['src/components/AppDrawer.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [ONE_HEAD], patterns: [FIXTURES_FOR_TESTS, SIM_FOR_DEMO] },
      ],
    },
  },
  {
    // The head itself, as the frame above.
    files: ['src/components/PageHead.tsx'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [ONE_FRAME], patterns: [FIXTURES_FOR_TESTS, SIM_FOR_DEMO] },
      ],
    },
  },
  {
    // index.ts holds the real clock and timers that drive the simulator, and the tests are left out.
    // src/store/ holds the rules the server shares: it takes the same rules, its tests left out too.
    files: ['src/sim/**/*.{ts,tsx}', 'src/store/**/*.{ts,tsx}'],
    ignores: ['src/sim/index.ts', 'src/sim/**/*.test.{ts,tsx}', 'src/store/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-properties': ['error', ...SIM_MEMBERS],
      'no-restricted-globals': [
        'error',
        {
          // Also refuses them on a global object.
          checkGlobalObject: true,
          globalObjects: GLOBAL_OBJECTS,
          globals: SIM_TIMERS.map((name) => ({ name, message: REAL_TIMER })),
        },
      ],
      'no-restricted-imports': [
        'error',
        {
          paths: SIM_MODULES,
          // Flat config replaces a rule's options instead of merging them: repeat the src/** block's.
          patterns: [FIXTURES_FOR_TESTS],
        },
      ],
      'no-restricted-syntax': ['error', ...SIM_SYNTAX],
    },
  },
  {
    // Flat config replaces a rule's options instead of merging them: repeat the block's above.
    files: ['src/store/**/*.{ts,tsx}'],
    ignores: ['src/store/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': ['error', ...SIM_SYNTAX, STORE_ON_DEMAND],
    },
  },
  {
    // The server imports src/store/ as it is: it reaches src/data/ and nothing else of the app.
    // Flat config replaces a rule's options instead of merging them, so this block repeats the
    // simulator block's paths and the fixtures pattern, and allows src/data/ and the store alone.
    files: ['src/store/**/*.{ts,tsx}'],
    ignores: ['src/store/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...SIM_MODULES, { name: 'vitest', message: STORE_VITEST }],
          patterns: [...STORE_PATTERNS, CONTRACT_SUITE],
        },
      ],
    },
  },
  {
    // contract.ts is the suite every store runs: the same imports, vitest allowed.
    files: ['src/store/contract.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: SIM_MODULES, patterns: STORE_PATTERNS }],
    },
  }
);
