import { EmptyState } from '@sckyzo/cosmos-react';
import { Hourglass } from 'lucide-react';
import { noDataText, type Unanswered } from '../data/noData';

/** In the place of a list whose source has never answered: an empty one would read as "none". */
export function NoDataYet({ waiting }: { waiting: Unanswered }) {
  return (
    <EmptyState compact icon={Hourglass} title="No data yet" description={noDataText(waiting)} />
  );
}
