import { EmptyState, RelativeTime } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { EVENT_LOOKS, kindLabel } from '../../components/eventLooks';
import type { ClusterEvent } from '../../data/model';
import { SideCard } from './SideCard';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

const SHOWN = 3;

type Look = (typeof EVENT_LOOKS)[ClusterEvent['kind']]['intent'];

// The feed's looks as a dot and the color of the pack's name, as Cosmos's Badge draws a dot and
// its text: a dark step in light, a light one in dark.
const COLORS: Record<Look, { dot: string; pack: string }> = {
  danger: { dot: 'bg-red-500', pack: 'text-red-700 dark:text-red-400' },
  warning: { dot: 'bg-amber-500', pack: 'text-amber-700 dark:text-amber-400' },
  success: { dot: 'bg-green-500', pack: 'text-green-700 dark:text-green-400' },
  info: { dot: 'bg-blue-500', pack: 'text-blue-700 dark:text-blue-400' },
  neutral: { dot: 'bg-gray-400 dark:bg-gray-500', pack: 'text-(--color-text-secondary)' },
};

/**
 * The three newest events of the host, newest first, with the looks of the activity feed, drawn
 * as the mockup's timeline: a thin line with a small dot per event, the pack's name in capitals
 * and in the event's color, then the event in the pack's own words, the time under it.
 */
export function ShortTimeline({
  events,
  now,
  onTab,
}: {
  /** The host's own events, newest first. */
  events: ClusterEvent[];
  now: number;
  onTab(tab: HostTab): void;
}) {
  return (
    <SideCard title="Timeline">
      {events.length === 0 ? (
        <EmptyState compact icon={History} title="Nothing happened on this host yet." />
      ) : (
        <>
          <ol className="relative ps-4 before:absolute before:start-1 before:top-1 before:bottom-1 before:w-0.5 before:bg-(--color-border)">
            {events.slice(0, SHOWN).map((ev) => {
              const colors = COLORS[EVENT_LOOKS[ev.kind].intent];
              const title = kindLabel(ev.kind);
              return (
                <li key={ev.id} className="relative pb-2.5 text-sm/snug">
                  <span
                    aria-hidden
                    className={`absolute -start-3.75 top-1.5 size-2 rounded-full ${colors.dot}`}
                  />
                  {/* At most two lines: the full text stays in the DOM, and in the title. */}
                  <p className="line-clamp-2 break-words" title={`${title}: ${ev.text}`}>
                    <span
                      className={`text-2xs font-semibold tracking-wide uppercase ${colors.pack}`}
                    >
                      {ev.src}
                    </span>{' '}
                    <span>{title}</span>: {ev.text}
                  </p>
                  <p className="text-xs text-(--color-text-muted)">
                    <RelativeTime value={ev.ts} now={now} />
                  </p>
                </li>
              );
            })}
          </ol>
          <TabLink tab="journal" onTab={onTab}>
            All events
          </TabLink>
        </>
      )}
    </SideCard>
  );
}
