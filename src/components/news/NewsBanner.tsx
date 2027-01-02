import { Button, Link } from '@sckyzo/cosmos-react';
import { Sparkles, TriangleAlert } from 'lucide-react';
import { Fragment, useLayoutEffect, useRef, type ReactNode, type Ref } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { focusIfLost } from '../../app/focus';
import type { NowData } from '../../pages/operations/useOperations';
import { Count } from './newsParts';
import { moreText, nodesText, SINCE_VISIT } from './newsText';
import { useFocusAfter } from './useFocusAfter';
import { useNews, type News } from './useNews';

const NEWEST = 3;
/** The longest set of nodes that reads well in the sentence. */
const SET_MAX = 24;

/** "login3 NodeHighLoad, c145 Services running (services) and 4 more issues". */
function Issues({ issues }: Pick<News, 'issues'>) {
  const more = issues.length - NEWEST;
  return (
    <>
      {issues.slice(0, NEWEST).map((issue, i) => {
        const { text, set } = nodesText(issue, SET_MAX);
        return (
          // A node is in one issue at most.
          <Fragment key={issue.hosts[0]}>
            {i > 0 && ', '}
            <span title={set} className="font-mono text-[13px]">
              {text}
            </span>{' '}
            {issue.title}
          </Fragment>
        );
      })}
      {more > 0 && (
        <>
          {' '}
          and <Link href={SINCE_VISIT}>{moreText(more)}</Link>
        </>
      )}
    </>
  );
}

function Band({
  ref,
  tone,
  children,
}: {
  ref: Ref<HTMLElement>;
  tone: string;
  children: ReactNode;
}) {
  return (
    <section
      ref={ref}
      aria-label="What is new"
      className={`flex items-center gap-x-3 rounded-lg border py-1.5 ps-4 pe-1.5 text-sm ${tone}`}
    >
      {children}
    </section>
  );
}

/**
 * What is new since the visit, in a line across the page under its title, when the reader chose it
 * in Profile: the newest by name, the rest as counts, and a button that marks it all as seen.
 * `onHeight` hears its height in px before the page is painted, 0 while it is not there.
 */
export function NewsBanner({
  now,
  onHeight,
}: {
  now: NowData;
  onHeight?: (height: number) => void;
}) {
  const news = useNews('banner', now);
  const focus = useFocusAfter(news !== null && news.unknown === null, focusIfLost);
  const band = useRef<HTMLElement>(null);
  // At each render: its text may take one more line.
  useLayoutEffect(() => onHeight?.(band.current?.offsetHeight ?? 0));
  if (news === null) return null;
  if (news.unknown !== null) {
    return (
      <Band ref={band} tone="border-amber-500/50 bg-amber-500/10">
        <TriangleAlert aria-hidden className="size-4 shrink-0 text-amber-600 dark:text-amber-400" />
        <p className="min-w-0 flex-1 py-1.5">{news.unknown}</p>
      </Band>
    );
  }
  return (
    <div className="contents" {...focus}>
      <Band ref={band} tone="border-brand-500/50 bg-brand-500/10">
        <Sparkles
          aria-hidden
          className="text-brand-600 dark:text-brand-400 size-4 shrink-0 max-sm:hidden"
        />
        <p className="min-w-0 flex-1">
          <strong>{news.title}:</strong>{' '}
          {news.counts.map((count, i) => (
            <Fragment key={count.key}>
              {i > 0 && '; '}
              {count.key === 'issues' ? <Issues issues={news.issues} /> : <Count count={count} />}
            </Fragment>
          ))}
          .
        </p>
        {/* A finger has 44 px: `after` reaches past the button. */}
        <Button
          icon={ACTION_ICONS.markSeen}
          size="sm"
          variant="secondary"
          onClick={() => void news.markSeen()}
          className="relative shrink-0 after:absolute after:-inset-1.5"
        >
          Mark as seen
        </Button>
      </Band>
    </div>
  );
}
