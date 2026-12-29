export const PARTITIONS_LAYOUT_KEY = 'bbui.slurm.partitionsLayout';

/** Every view whose choice is kept in the browser. "Clear browser data" in Profile removes them. */
export const CHOICE_KEYS: readonly string[] = [PARTITIONS_LAYOUT_KEY];

/**
 * The view chosen on a page. `site` is what the site's setting looks like: a choice only holds for
 * the setting it was made on. The caller checks that it still knows the view.
 */
export function readChoice(key: string, site: string): string | null {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return null;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: the choice is a preference, fall back to the site setting.
    return null;
  }
  if (typeof stored !== 'object' || stored === null) return null;
  const choice = stored as { layout?: unknown; site?: unknown };
  return typeof choice.layout === 'string' && choice.site === site ? choice.layout : null;
}

export function keepChoice(key: string, layout: string, site: string): void {
  try {
    localStorage.setItem(key, JSON.stringify({ layout, site }));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}
