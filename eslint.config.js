import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';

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
      'no-restricted-imports': [
        'error',
        { patterns: [{ group: ['**/fixtures/**'], message: 'Fixtures are for tests only.' }] },
      ],
    },
  },
  {
    // The simulator is deterministic: it runs on the world's clock, scheduler and seeded draws.
    // index.ts holds the real clock and timers that drive it, and the tests are left out.
    files: ['src/sim/**/*.{ts,tsx}'],
    ignores: ['src/sim/index.ts', 'src/sim/**/*.test.{ts,tsx}'],
    rules: {
      'no-restricted-properties': [
        'error',
        {
          object: 'Date',
          property: 'now',
          message: "Read the world's clock: only src/sim/index.ts reads the real one.",
        },
        {
          object: 'Math',
          property: 'random',
          message: "Draw from the world's seeded generator (src/sim/rng.ts).",
        },
      ],
      'no-restricted-globals': [
        'error',
        {
          // Also refuses them on a global object: globalThis, window, self and Node's global.
          checkGlobalObject: true,
          globalObjects: ['global'],
          globals: [
            {
              name: 'setTimeout',
              message: "Use the world's scheduler: only src/sim/index.ts holds real timers.",
            },
            {
              name: 'setInterval',
              message: "Use the world's scheduler: only src/sim/index.ts holds real timers.",
            },
          ],
        },
      ],
    },
  }
);
