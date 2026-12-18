import type { Config } from '../../config';

export type PartitionsLayout = 'cards' | 'table';

export const PARTITIONS_LAYOUT_KEY = 'bbui.slurm.partitionsLayout';

const isPartitionsLayout = (value: unknown): value is PartitionsLayout =>
  value === 'cards' || value === 'table';

/** What the site setting looks like; a stored choice is only valid for the setting it overrode. */
function siteKey(slurm: Config['slurm']): string {
  return `${slurm.partitionsLayout}/${slurm.partitionsCardsMax}`;
}

export function loadLayoutChoice(slurm: Config['slurm']): PartitionsLayout | null {
  let stored: unknown;
  try {
    const raw = localStorage.getItem(PARTITIONS_LAYOUT_KEY);
    if (raw === null) return null;
    stored = JSON.parse(raw);
  } catch {
    // Unreadable storage or corrupt JSON: the choice is a preference, fall back to the site setting.
    return null;
  }
  if (typeof stored !== 'object' || stored === null) return null;
  const { layout, site } = stored as { layout?: unknown; site?: unknown };
  return isPartitionsLayout(layout) && site === siteKey(slurm) ? layout : null;
}

export function saveLayoutChoice(layout: PartitionsLayout, slurm: Config['slurm']): void {
  try {
    localStorage.setItem(PARTITIONS_LAYOUT_KEY, JSON.stringify({ layout, site: siteKey(slurm) }));
  } catch {
    // Blocked or full storage only costs the persistence; it must not break the UI.
  }
}

export function resolveLayout(
  slurm: Config['slurm'],
  count: number,
  choice: PartitionsLayout | null
): PartitionsLayout {
  if (choice !== null) return choice;
  if (slurm.partitionsLayout !== 'auto') return slurm.partitionsLayout;
  return count <= slurm.partitionsCardsMax ? 'cards' : 'table';
}
