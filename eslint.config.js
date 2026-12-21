import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';

// Only the tests import fixtures. The src/** block below refuses them elsewhere, and the simulator
// block repeats the pattern.
const FIXTURES_FOR_TESTS = { group: ['**/fixtures/**'], message: 'Fixtures are for tests only.' };

// The simulator is deterministic: it runs on the world's clock, scheduler and seeded draws.
const REAL_CLOCK = "Read the world's clock: only src/sim/index.ts reads the real one.";
const REAL_TIMER = "Use the world's scheduler: only src/sim/index.ts holds real timers.";
const REAL_DRAW = "Draw from the world's seeded generator (src/sim/rng.ts).";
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
    message: "Draw it from the world's seeded generator: uuid() in src/sim/rng.ts.",
  },
  // process.hrtime also covers process.hrtime.bigint.
  { object: 'process', property: 'hrtime', message: REAL_CLOCK },
  { object: 'process', property: 'uptime', message: REAL_CLOCK },
  { object: 'process', property: 'nextTick', message: REAL_TIMER },
];
const SIM_TIMERS = [
  'setTimeout',
  'setInterval',
  'setImmediate',
  'queueMicrotask',
  'requestAnimationFrame',
  'requestIdleCallback',
];
// Node's modules that hand out the same clock, timers and draws under other names, with or
// without the node: prefix.
const SIM_MODULES = [
  { module: 'crypto', message: REAL_DRAW },
  { module: 'perf_hooks', message: REAL_CLOCK },
  {
    module: 'process',
    message:
      "Read the world's clock and use the world's scheduler: only src/sim/index.ts holds the real ones.",
  },
  { module: 'timers', message: REAL_TIMER },
  { module: 'timers/promises', message: REAL_TIMER },
].flatMap(({ module, message }) => [module, `node:${module}`].map((name) => ({ name, message })));
// A call or new whose callee is Date itself, named bare or reached through a global object.
const DATE_CALLEE = `:is([callee.name='Date'], [callee.object.name=${GLOBAL_OBJECT}][callee.property.name='Date'])`;

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '.cache/**',
      'mockup/**',
      'docs/**',
      '.superpowers/**',
      '**/dist-server/**',
      '**/dist-lab/**',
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
    // index.ts holds the real clock and timers that drive the simulator, and the tests are left out.
    files: ['src/sim/**/*.{ts,tsx}'],
    ignores: ['src/sim/index.ts', 'src/sim/**/*.test.{ts,tsx}'],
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
      'no-restricted-syntax': [
        'error',
        ...SIM_MEMBERS.map(({ object, property, message }) => ({
          selector: `MemberExpression[object.object.name=${GLOBAL_OBJECT}][object.property.name='${object}'][property.name='${property}']`,
          message,
        })),
        {
          selector: `NewExpression[arguments.length=0]${DATE_CALLEE}`,
          message:
            "Pass the world's time, as in new Date(w.now): with no argument it reads the real clock.",
        },
        {
          selector: `CallExpression${DATE_CALLEE}`,
          message: "Format the world's time with new Date(at): Date() reads the real clock.",
        },
        // no-restricted-imports checks static imports and exports only, not import().
        ...SIM_MODULES.map(({ name, message }) => ({
          selector: `ImportExpression[source.value='${name}']`,
          message,
        })),
      ],
    },
  }
);
