import { cpus } from 'node:os';

/**
 * How many browsers a Playwright run starts at once: what E2E_WORKERS asks for, 1 to 8. Without it,
 * Playwright's own default, half the cores, but 8 at most. On a 32-core machine the default is 16,
 * which took a machine of 16 GB out of memory. The Makefile refuses the same values before the run
 * waits for the machine lock.
 */
export function workersOf(value: string | undefined, cores: number): number {
  const asked = value?.trim();
  if (!asked) return Math.min(8, Math.max(1, Math.floor(cores / 2)));
  if (!/^[1-8]$/.test(asked)) {
    throw new Error(`E2E_WORKERS must be from 1 to 8, not '${asked}'`);
  }
  return Number(asked);
}

export const WORKERS = workersOf(process.env.E2E_WORKERS, cpus().length);
