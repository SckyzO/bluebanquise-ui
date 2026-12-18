import { EmptyState, SegmentedControl } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { useState } from 'react';
import { DemoBadge } from '../../components/DemoBadge';
import { Panel } from '../../components/Panel';
import { filterLines, journalOf, type JournalFilter } from '../../data/hostJournal';
import type { ActionJob } from '../../data/model';
import type { HostInput } from '../../data/production';
import type { OpenLogbook } from './HostActionDialogs';
import { HostJobs } from './HostJobs';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';

const FILTERS: { value: JournalFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'notes', label: 'Notes' },
  { value: 'logbook', label: 'Logbook' },
  { value: 'events', label: 'Events' },
];

const EMPTY: Record<JournalFilter, string> = {
  all: 'Nothing in this journal yet.',
  notes: 'No note yet.',
  logbook: 'No logbook entry yet.',
  events: 'No event yet.',
};

/** The host's Journal: the add field, every line under a filter, then the actions the packs ran. */
export function JournalPage({
  input,
  actions,
  now,
  onLogbook,
}: {
  input: HostInput;
  actions: ActionJob[];
  now: number;
  onLogbook: OpenLogbook;
}) {
  const [filter, setFilter] = useState<JournalFilter>('all');
  const host = input.detail.host.name;
  const lines = filterLines(journalOf(input), filter);
  return (
    <div className="space-y-4">
      <Panel
        title="Journal"
        sub="Notes, logbook and events of this host"
        help={<DemoBadge what="notes and logbook entries" />}
        action={
          <SegmentedControl
            aria-label="Show"
            size="sm"
            options={FILTERS}
            value={filter}
            onChange={setFilter}
          />
        }
      >
        <div className="space-y-3">
          <JournalAdd host={host} onLogbook={onLogbook} />
          {lines.length === 0 ? (
            <EmptyState compact icon={History} title={EMPTY[filter]} />
          ) : (
            <JournalLines host={host} lines={lines} now={now} />
          )}
        </div>
      </Panel>
      <HostJobs jobs={actions} now={now} />
    </div>
  );
}
