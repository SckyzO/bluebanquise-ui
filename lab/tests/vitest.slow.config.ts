import { defineConfig } from 'vitest/config';
import quick from './vitest.config.ts';

// The slow lab tests (`make lab-test-slow`): the scenarios that wait for the rules' real `for`
// delays. The quick config's settings with their own include; spread, not mergeConfig, which would
// append the two include lists.
export default defineConfig({
  test: {
    ...quick.test,
    include: ['lab/tests/slow/*.test.ts'],
  },
});
