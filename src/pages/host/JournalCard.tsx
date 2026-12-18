import { EmptyState, SectionCard } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { useId } from 'react';
import { DemoBadge } from '../../components/DemoBadge';
import { cardLines, journalOf } from '../../data/hostJournal';
import type { HostInput } from '../../data/production';
import type { OpenLogbook } from './HostActionDialogs';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

/**
 * The host's Journal on the Overview: the add field, then the lines of the last 24 h, eight at
 * most, with a link to the whole Journal. `now` is the snapshot's, which sets the 24 h window.
 */
export function JournalCard({
  input,
  now,
  onTab,
  onLogbook,
}: {
  input: HostInput;
  now: number;
  onTab: (tab: HostTab) => void;
  onLogbook: OpenLogbook;
}) {
  const host = input.detail.host.name;
  const lines = cardLines(journalOf(input), now);
  const id = useId();
  return (
    <SectionCard
      id={id}
      as="h2"
      title="Journal"
      desc="notes, logbook, events · 24 h"
      icon={History}
      badge={<DemoBadge what="notes and logbook entries" />}
      action={
        <TabLink tab="journal" onTab={onTab} aria-label="All journal lines">
          All
        </TabLink>
      }
    >
      <div className="space-y-3">
        <JournalAdd host={host} onLogbook={onLogbook} />
        {lines.length === 0 ? (
          <EmptyState compact icon={History} title="Nothing happened in 24 h" />
        ) : (
          <JournalLines host={host} lines={lines} now={now} />
        )}
      </div>
    </SectionCard>
  );
}
