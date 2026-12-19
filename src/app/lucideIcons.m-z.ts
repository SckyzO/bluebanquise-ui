import type { LucideIcon } from 'lucide-react';

// lucide's icons from m to z, aliases included, keyed by their module paths, whose names are
// lucide's. Half of the full set: the whole of it is over the 500 kB of tests/build/chunk-size.sh.
// Only src/app/linkIcons.ts imports it, on demand.
export default import.meta.glob<LucideIcon>(
  ['/node_modules/lucide-react/dist/esm/icons/[m-z]*.mjs', '!**/index.mjs'],
  {
    eager: true,
    import: 'default',
  }
);
