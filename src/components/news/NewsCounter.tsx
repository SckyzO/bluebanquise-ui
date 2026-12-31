import { Button, Link, Popover } from '@sckyzo/cosmos-react';
import {
  Check,
  CircleAlert,
  NotebookPen,
  TriangleAlert,
  Undo2,
  Wrench,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { focusIfLost } from '../../app/focus';
import { formatDuration } from '../../data/age';
import { countText } from '../../data/clusterSize';
import { fold } from '../../data/nodeset';
import { selectSnapshot, useSnapshot } from '../../data/source';
import type { HandoverCount, NewIssue } from '../../pages/operations/handover';
import type { NowData } from '../../pages/operations/useOperations';
import { Cut } from '../table/cells';
import { isLongSet } from '../table/pageOf';
import { useNews, type News } from './useNews';

const ISSUES_MAX = 6;
/** The longest set of nodes that its column has room for. */
const SET_MAX = 12;
const SINCE_VISIT = '/operations?since=visit';

const MARKS: Record<Exclude<HandoverCount['key'], 'issues'>, { icon: LucideIcon; ink: string }> = {
  returned: { icon: Undo2, ink: 'text-green-600 dark:text-green-400' },
  notes: { icon: NotebookPen, ink: 'text-blue-600 dark:text-blue-400' },
  maintenances: { icon: Wrench, ink: 'text-blue-600 dark:text-blue-400' },
};

function Issue({ issue, now, close }: { issue: NewIssue; now: number; close: () => void }) {
  const { hosts, title, at } = issue;
  const set = fold(hosts);
  return (
    <li className="grid grid-cols-[1rem_6rem_minmax(0,1fr)_auto] items-center gap-2">
      <CircleAlert aria-hidden className="size-4 text-red-600 dark:text-red-400" />
      <Link
        href={`/operations?issue=${encodeURIComponent(hosts[0]!)}`}
        onClick={close}
        title={set}
        className="truncate font-mono text-[13px]"
      >
        {isLongSet(hosts, set, SET_MAX) ? `${countText(hosts.length)} nodes` : set}
      </Link>
      <Cut text={title} />
      <span className="text-xs text-(--color-text-secondary) tabular-nums">
        {formatDuration(now - at)}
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
                  {countText(more)} more {more === 1 ? 'issue' : 'issues'}
                </Link>
              </p>
            )}
          </div>
        )}
        {news.counts.map(({ key, count, words, href }) => {
          if (key === 'issues') return null;
          const { icon: Icon, ink } = MARKS[key];
          const text = `${countText(count)} ${words}`;
          return (
            <p key={key} className="flex items-center gap-2 text-sm">
              <Icon aria-hidden className={`size-4 ${ink}`} />
              {href === null ? (
                text
              ) : (
                <Link href={href} onClick={close}>
                  {text}
                </Link>
              )}
            </p>
          );
        })}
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
            <Button size="sm" variant="secondary" icon={Check} onClick={mark}>
              Mark as seen
            </Button>
          )}
        </div>
        {news.unknown === null ? (
          <List news={news} close={close} />
        ) : (
          <p className="px-4 py-3 text-sm">What is new is not known: {news.unknown}</p>
        )}
      </Popover.Content>
    </Popover>
  );
}

/**
 * How much is new since the visit, in the `badge` of the page's header; a click gives the list.
 * Nothing while nothing is new. As high as the title, so that the page does not move when it comes:
 * on a phone, "News not known" is its triangle alone.
 */
export function NewsCounter({ now }: { now: NowData }) {
  const news = useNews(now);
  const isShown = news !== null;
  const hasFocus = useRef(false);
  // The counter, or its window, had the focus and went with it: its news was seen, or is over.
  useEffect(() => {
    if (isShown || !hasFocus.current) return;
    hasFocus.current = false;
    focusIfLost();
  }, [isShown]);
  if (news === null) return null;
  return (
    <div
      className="contents"
      onFocus={() => void (hasFocus.current = true)}
      onBlur={() => void (hasFocus.current = false)}
    >
      <Counter news={news} />
    </div>
  );
}
