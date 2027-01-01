import type { Service, ServiceState } from '../../data/services';

/** The color of each state. The words beside it say the same. */
export const STATE_INK: Record<ServiceState, string> = {
  ok: 'text-green-600 dark:text-green-400',
  old: 'text-amber-700 dark:text-amber-400',
  down: 'text-red-600 dark:text-red-400',
  waiting: 'text-(--color-text-muted)',
};

/** The state of the services as a whole, the word of the page and the one of their window. */
export function overallOf(
  services: Service[],
  isBbuiOut: boolean
): { state: ServiceState; word: string; short: string } {
  if (isBbuiOut) return { state: 'waiting', word: 'Services not known', short: 'Not known' };
  const has = (state: ServiceState) => services.some((service) => service.state === state);
  const all = services.length;
  const well = services.filter(({ state }) => state === 'ok').length;
  if (well === all) return { state: 'ok', word: `${all} services OK`, short: 'All answer' };
  // The banner has these at once, whatever else is awaited.
  if (has('down') || has('old')) {
    return {
      state: has('down') ? 'down' : 'old',
      word: `${well} of ${all} services OK`,
      short: `${well} of ${all} OK`,
    };
  }
  return { state: 'waiting', word: 'Checking the services', short: 'Checking' };
}
