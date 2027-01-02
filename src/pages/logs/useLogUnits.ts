import { useSource } from '../../data/source';
import { usePolledQuery } from '../../data/usePolledQuery';

/** How often the source is asked: it may give the names it has read not long ago. */
const REFRESH_MS = 30_000;

const NONE: string[] = [];

/**
 * The names of the units of the site, sorted: none until they answer. With `chosen`, the unit of a
 * link, whatever the site has now.
 */
export function useLogUnits(chosen: string): string[] {
  const source = useSource();
  const { value } = usePolledQuery(
    'log-units',
    0,
    false,
    null,
    ({ signal }) => source.queryLogUnits(signal),
    () => null,
    REFRESH_MS
  );
  const known = value ?? NONE;
  return chosen === '' || known.includes(chosen) ? known : [...known, chosen].sort();
}
