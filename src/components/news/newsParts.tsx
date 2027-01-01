// What the three places of the news share.
import { Link } from '@sckyzo/cosmos-react';
import { CircleAlert, NotebookPen, Undo2, Wrench, type LucideIcon } from 'lucide-react';
import { countText } from '../../data/clusterSize';
import type { HandoverCount, NewIssue } from '../../pages/operations/handover';
import { nodesText } from './newsText';

const MARKS: Record<HandoverCount['key'], { icon: LucideIcon; ink: string }> = {
  issues: { icon: CircleAlert, ink: 'text-red-600 dark:text-red-400' },
  returned: { icon: Undo2, ink: 'text-green-600 dark:text-green-400' },
  notes: { icon: NotebookPen, ink: 'text-blue-600 dark:text-blue-400' },
  maintenances: { icon: Wrench, ink: 'text-blue-600 dark:text-blue-400' },
};

export function Mark({ of }: { of: HandoverCount['key'] }) {
  const { icon: Icon, ink } = MARKS[of];
  return <Icon aria-hidden className={`size-4 shrink-0 ${ink}`} />;
}

/** One count and its words, with the link that it has for the reader. */
export function Count({ count, onFollow }: { count: HandoverCount; onFollow?: () => void }) {
  const text = `${countText(count.count)} ${count.words}`;
  return count.href === null ? (
    text
  ) : (
    <Link href={count.href} onClick={onFollow}>
      {text}
    </Link>
  );
}

/** The nodes of an issue, which open it, in a column. */
export function IssueLink({ issue, onFollow }: { issue: NewIssue; onFollow: () => void }) {
  const { text, set } = nodesText(issue, 12);
  return (
    <Link
      href={`/operations?issue=${encodeURIComponent(issue.hosts[0]!)}`}
      onClick={onFollow}
      title={set}
      className="truncate font-mono text-[13px]"
    >
      {text}
    </Link>
  );
}
