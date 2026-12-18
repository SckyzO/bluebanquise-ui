import { DemoBadge } from '../../components/DemoBadge';
import { cardLines, journalOf } from '../../data/hostJournal';
import type { HostInput } from '../../data/production';
import type { OpenLogbook } from './HostActionDialogs';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';
import { CardMeta, OverviewCard } from './OverviewCard';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

/**
 * The host's Journal on the Overview: the add field, then the lines of the last 24 h, eight at
 * most, with a link to the whole Journal. `input.now` sets the 24 h window.
 */
export function JournalCard({
  input,
  onTab,
  onLogbook,
}: {
  input: HostInput;
  onTab: (tab: HostTab) => void;
  onLogbook: OpenLogbook;
}) {
  const host = input.detail.host.name;
  const lines = cardLines(journalOf(input), input.now);
  return (
    <OverviewCard
      title="Journal"
      meta={<CardMeta>notes, logbook, events · 24 h</CardMeta>}
      action={
        <span className="flex items-center gap-2">
          <DemoBadge what="notes and logbook entries" />
          <TabLink tab="journal" onTab={onTab} aria-label="All journal lines">
            All
          </TabLink>
        </span>
      }
    >
      <div className="space-y-3">
        <JournalAdd host={host} onLogbook={onLogbook} />
        {lines.length === 0 ? (
          <p className="text-sm text-(--color-text-secondary)">Nothing happened in 24 h</p>
        ) : (
          <JournalLines host={host} lines={lines} now={input.now} />
        )}
      </div>
    </OverviewCard>
  );
}
