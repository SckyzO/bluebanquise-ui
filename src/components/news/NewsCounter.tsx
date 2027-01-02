import { Button, Link, Popover } from '@sckyzo/cosmos-react';
import { TriangleAlert } from 'lucide-react';
import { useId, useState } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { focusIfLost } from '../../app/focus';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
import { selectSnapshot, useSnapshot } from '../../data/source';
import type { NewIssue } from '../../pages/operations/handover';
import type { NowData } from '../../pages/operations/useOperations';
import { Cut } from '../table/cells';
import { Count, IssueLink, Mark } from './newsParts';
import { moreText, SINCE_VISIT } from './newsText';
import { useFocusAfter } from './useFocusAfter';
import { useNews, type News } from './useNews';

const ISSUES_MAX = 6;

function Issue({ issue, now, close }: { issue: NewIssue; now: number; close: () => void }) {
  return (
    <li className="grid grid-cols-[1rem_6rem_minmax(0,1fr)_auto] items-center gap-2">
      <Mark of="issues" />
      <IssueLink issue={issue} onFollow={close} />
      <Cut text={issue.title} />
      <span className="text-xs text-(--color-text-secondary) tabular-nums">
        {formatDuration(now - issue.at)}
      </span>
    </li>
  );
}

function List({ news, close }: { news: News; close: () => void }) {
  const { now } = useSnapshot(selectSnapshot);
  const shown = news.issues.slice(0, ISSUES_MAX);
  const more = news.issues.length - shown.length;
  return (
    <>
      <div className="flex flex-col gap-3 px-4 py-3">
        {shown.length > 0 && (
          <div>
            <ul aria-label="New issues" className="flex flex-col gap-1.5 text-sm">
              {shown.map((issue) => (
                // A node is in one issue at most.
                <Issue key={issue.hosts[0]} issue={issue} now={now} close={close} />
              ))}
            </ul>
            {more > 0 && (
              <p className="mt-1.5 ps-6 text-sm">
                <Link href={SINCE_VISIT} onClick={close}>
                  {moreText(more)}
                </Link>
              </p>
            )}
          </div>
        )}
        {news.counts
          .filter(({ key }) => key !== 'issues')
          .map((count) => (
            <p key={count.key} className="flex items-center gap-2 text-sm">
              <Mark of={count.key} />
              <Count count={count} onFollow={close} />
            </p>
          ))}
      </div>
      <p className="border-t border-(--color-border) px-4 py-2.5 text-xs">
        <Link href={SINCE_VISIT} onClick={close}>
          All of it in Operations <span aria-hidden="true">→</span>
        </Link>
      </p>
    </>
  );
}

/** A finger has 44 px at least: `after` reaches past the pill, whose height is the title's. */
const PILL =
  'relative after:absolute after:-inset-x-1 after:-inset-y-2.5 ms-1.5 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-3 text-xs font-semibold whitespace-nowrap';

function Counter({ news }: { news: News }) {
  const [open, setOpen] = useState(false);
  const titleId = useId();
  const close = () => setOpen(false);
  const mark = async () => {
    if (await news.markSeen()) close();
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {news.unknown === null ? (
        <Popover.Trigger className={`${PILL} bg-brand-500 text-white`}>
          {countText(news.total)} new
        </Popover.Trigger>
      ) : (
        <Popover.Trigger
          className={`${PILL} border border-amber-500/60 bg-amber-500/10 text-amber-800 dark:text-amber-400`}
        >
          <TriangleAlert aria-hidden className="size-3.5" />
          <span className="max-sm:sr-only">News not known</span>
        </Popover.Trigger>
      )}
      <Popover.Content
        aria-labelledby={titleId}
        width="w-[min(520px,calc(100vw-2rem))]"
        padding="p-0"
      >
        <div className="flex items-center justify-between gap-3 border-b border-(--color-border) px-4 py-2.5">
          <p id={titleId} className="text-sm font-semibold">
            {news.title}
          </p>
          {news.unknown === null && (
            <Button icon={ACTION_ICONS.markSeen} size="sm" variant="secondary" onClick={mark}>
              Mark as seen
            </Button>
          )}
        </div>
        {news.unknown === null ? (
          <List news={news} close={close} />
        ) : (
          <p className="px-4 py-3 text-sm">{news.unknown}</p>
        )}
      </Popover.Content>
    </Popover>
  );
}

/**
 * How much is new since the visit, in the `badge` of the page's header; a click gives the list.
 * Nothing shows while nothing is new, nor when the news has another place, chosen in Profile. As
 * high as the title, so that the page does not move when it comes: on a phone, "News not known" is
 * its triangle alone.
 */
export function NewsCounter({ now }: { now: NowData }) {
  const news = useNews('counter', now);
  const focus = useFocusAfter(news !== null, focusIfLost);
  if (news === null) return null;
  return (
    <div className="contents" {...focus}>
      <Counter news={news} />
    </div>
  );
}
