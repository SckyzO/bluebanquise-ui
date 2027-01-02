import { Button } from '@sckyzo/cosmos-react';
import { useCallback, useId, useRef } from 'react';
import { ACTION_ICONS } from '../actionIcons';
import { focusIsLost } from '../../app/focus';
import { Cut } from '../table/cells';
import { Count, IssueLink, Mark } from './newsParts';
import { useFocusAfter } from './useFocusAfter';
import type { News } from './useNews';

const NEWEST = 3;

/**
 * What is new since the visit, at the top of the bell's panel: its counts, and the newest issues by
 * name. `news` is null while there is none: the focus it had then goes to the panel, which stays.
 */
export function BellNews({ news, close }: { news: News | null; close: () => void }) {
  const titleId = useId();
  const place = useRef<HTMLDivElement>(null);
  const toPanel = useCallback(() => {
    if (focusIsLost()) place.current?.closest<HTMLElement>('[role="dialog"]')?.focus();
  }, []);
  const focus = useFocusAfter(news !== null && news.unknown === null, toPanel);
  return (
    <div ref={place} className="border-(--color-border)! empty:hidden" {...focus}>
      {news !== null && (
        <section aria-labelledby={titleId} className="bg-brand-500/10 px-4 py-3 text-sm">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <h4 id={titleId} className="font-bold text-(--color-text-primary)">
              {news.fromVisit ? 'Since your visit' : 'In the last 24 hours'}
            </h4>
            {news.unknown === null && (
              <Button
                icon={ACTION_ICONS.markSeen}
                size="sm"
                variant="secondary"
                onClick={() => void news.markSeen()}
              >
                Mark as seen
              </Button>
            )}
          </div>
          {news.unknown ?? (
            <ul className="flex flex-col gap-1.5">
              {news.counts.map((count) => (
                <li key={count.key}>
                  <p className="flex items-center gap-2">
                    <Mark of={count.key} />
                    <span>
                      <Count count={count} onFollow={close} />
                    </span>
                  </p>
                  {count.key === 'issues' && (
                    <ul aria-label="The newest" className="mt-1 flex flex-col gap-1 ps-6">
                      {news.issues.slice(0, NEWEST).map((issue) => (
                        // A node is in one issue at most.
                        <li
                          key={issue.hosts[0]}
                          className="grid grid-cols-[6rem_minmax(0,1fr)] items-baseline gap-2"
                        >
                          <IssueLink issue={issue} onFollow={close} />
                          {/* A finger cannot point at it: a phone has it whole. */}
                          <Cut text={issue.title} className="max-sm:whitespace-normal" />
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
