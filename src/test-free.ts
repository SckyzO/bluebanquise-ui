// Kept here, so that a test that leaves its timers faked changes nothing to it.
const { setTimeout: later } = globalThis;

/**
 * For the `beforeEach` of a file whose tests each draw a whole cluster: one real turn of the event
 * loop, which lets go of the page and the cluster of the test before. What a WeakRef has touched
 * lives until the microtasks end, and tests that wait for nothing follow each other within them:
 * Slurm.test.tsx kept them all, 1.7 GB at the end.
 *
 * Not in test-setup.ts, for every file: some tests of Host.test.tsx and MetricTiles.test.tsx fail
 * with it. In the first, a frame asked for under faked timers never comes once they are real again,
 * and jsdom then gives no other; a real one still due from the test before hides that.
 */
export const freeLastTest = () => new Promise<void>((resolve) => void later(resolve));
