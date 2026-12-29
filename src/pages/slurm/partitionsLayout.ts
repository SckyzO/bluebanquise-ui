import { keepChoice, PARTITIONS_LAYOUT_KEY, readChoice } from '../../app/keptChoice';
import type { Config } from '../../config';

export type PartitionsLayout = 'cards' | 'table';

const isPartitionsLayout = (value: unknown): value is PartitionsLayout =>
  value === 'cards' || value === 'table';

/** What the site setting looks like; a stored choice is only valid for the setting it overrode. */
function siteKey(slurm: Config['slurm']): string {
  return `${slurm.partitionsLayout}/${slurm.partitionsCardsMax}`;
}

export function loadLayoutChoice(slurm: Config['slurm']): PartitionsLayout | null {
  const layout = readChoice(PARTITIONS_LAYOUT_KEY, siteKey(slurm));
  return isPartitionsLayout(layout) ? layout : null;
}

export function saveLayoutChoice(layout: PartitionsLayout, slurm: Config['slurm']): void {
  keepChoice(PARTITIONS_LAYOUT_KEY, layout, siteKey(slurm));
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
