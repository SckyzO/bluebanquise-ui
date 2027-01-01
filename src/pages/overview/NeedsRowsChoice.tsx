import { needsRowsOf } from '../../config';
import { NEEDS_ROWS_OPTIONS, NEEDS_ROWS_WORDS, OVERVIEW } from '../settings/labels';
import { DisplayChoice } from './DisplayChoice';
import { useOverviewChoices } from './overviewChoices';

/** How many rows "What needs someone" has: as many as the window holds, or a number. */
export function NeedsRowsChoice() {
  const { needsRows, set } = useOverviewChoices();
  return (
    <DisplayChoice
      label={OVERVIEW.needsRows}
      words={NEEDS_ROWS_WORDS}
      options={NEEDS_ROWS_OPTIONS}
      value={`${needsRows}`}
      onChange={(next) => set({ needsRows: needsRowsOf(next) })}
    />
  );
}
