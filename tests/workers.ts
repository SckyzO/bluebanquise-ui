import { cpus } from 'node:os';

/**
 * How many browsers the Playwright runs start at once: Playwright's own default, half the cores,
 * but 8 at most. On a 32-core machine the default is 16, which took a machine of 16 GB out of memory.
 */
export const WORKERS = Math.min(8, Math.max(1, Math.floor(cpus().length / 2)));
