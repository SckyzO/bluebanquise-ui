import { resolve } from 'node:path';

/**
 * Where a run of `make test-screens` keeps its pictures, from the repository's root:
 * `base/` (the base's, which the working tree's must match), `raw/` (the base's again, byte for
 * byte) and `run/` (Playwright's results: expected, actual and diff on a failure). tests/screens/
 * screens.sh passes SCREENS_RESULTS to the container, a folder inside the worktree.
 */
export const RESULTS = resolve(process.env.SCREENS_RESULTS ?? 'test-results/screens');

/** Which side the run pictures: the base writes the pictures, the working tree is compared with them. */
export const SIDE = process.env.SCREENS_SIDE;
if (SIDE !== 'base' && SIDE !== 'head') {
  throw new Error(
    'SCREENS_SIDE is neither base nor head: compare the screens with `make test-screens`.'
  );
}
