import { EmptyState } from '@sckyzo/cosmos-react';
import { Hourglass } from 'lucide-react';
import { noDataText, type Unanswered } from '../data/noData';

/**
 * In the place of a list whose source has never answered: an empty one would read as "none".
 * `waiting` is the read it waits for, or the sentence that says why.
 */
export function NoDataYet({ waiting }: { waiting: Unanswered | string }) {
  const why = typeof waiting === 'string' ? waiting : noDataText(waiting);
  return <EmptyState compact icon={Hourglass} title="No data yet" description={why} />;
}
