import { EmptyState, SegmentedControl } from '@sckyzo/cosmos-react';
import { History } from 'lucide-react';
import { useState } from 'react';
import { Needs } from '../../app/notConnected';
import { usePartState } from '../../app/site';
import { DemoBadge } from '../../components/DemoBadge';
import { Panel } from '../../components/Panel';
import { RefreshError } from '../../components/RefreshError';
import { PACK_NAMES } from '../../data/actionNames';
import {
  eventsSilence,
  filterLines,
  journalOf,
  needsAudit,
  noLineText,
  onlySupervisionEvents,
  type JournalFilter,
} from '../../data/hostJournal';
import type { ActionJob, Snapshot } from '../../data/model';
import { noDataText, reasonOf, STORE_NAME, waitingForRecord } from '../../data/noData';
import { isInstalled } from '../../data/packs';
import type { HostInput } from '../../data/production';
import { heldError, readRefreshError } from '../../data/refreshError';
import { useSnapshot, useSource } from '../../data/source';
import type { OpenLogbook } from './HostActionDialogs';
import { HostJobs } from './HostJobs';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';
import { sectionLabel } from './sections';

const selectReads = (s: Snapshot) => s.reads;

const FILTERS: { value: JournalFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'notes', label: 'Notes' },
  { value: 'logbook', label: 'Logbook' },
  { value: 'events', label: 'Events' },
];

const EMPTY: Record<Exclude<JournalFilter, 'all'>, string> = {
  notes: 'No note yet.',
  logbook: 'No logbook entry yet.',
  events: 'No event yet.',
};

/** The packs that keep a list of their jobs: Supervision keeps none. */
const LISTS = ['operation', 'slurm'] as const;

/** The actions the packs ran on the host. Nothing on a site where nothing lists them. */
function Actions({ input, actions }: { input: HostInput; actions: ActionJob[] }) {
  const { can } = useSource();
  const reads = useSnapshot(selectReads);
  const lists = LISTS.filter((pack) => isInstalled(input.sources[pack]));
  if (lists.length === 0 && !can.actions) return null;
  const waited = lists.find((pack) => reads[`${pack}Jobs`].asOf === null);
  const waiting =
    waited === undefined
      ? null
      : {
          read: reasonOf(reads[`${waited}Summary`], reads[`${waited}Jobs`]),
          source: PACK_NAMES[waited],
        };
  // A list that came and can no longer be read is old: a silent one is the banner's to say.
  const old = lists
    .map((pack) => readRefreshError(reads[`${pack}Jobs`], PACK_NAMES[pack]))
    .filter((error) => error !== null);
  return (
    <HostJobs
      jobs={actions}
      waiting={waiting}
      old={old}
      listed={!can.actions}
      only={lists.length === 1 ? PACK_NAMES[lists[0]!] : null}
      now={input.now}
    />
  );
}

/**
 * The host's Journal: the add field, every line under a filter, then the actions the packs ran.
 * Without a store, the events of the packs alone, with nothing to filter. While the store has not
 * answered, every filter but Events says so. With no line, All and Events speak of what BBUI reads:
 * the events of the packs, but for Supervision's, are in their audit.
 */
export function JournalPage({
  input,
  actions,
  onLogbook,
}: {
  input: HostInput;
  actions: ActionJob[];
  onLogbook: OpenLogbook;
}) {
  const [filter, setFilter] = useState<JournalFilter>('all');
  const host = input.detail.host.name;
  const { store, reads } = input.detail;
  const title = sectionLabel('journal', store !== null);
  const shown = store === null ? 'events' : filter;
  const lines = filterLines(journalOf(input), shown);
  // The notes and the logbook wait for no pack.
  const silence = shown === 'all' || shown === 'events' ? eventsSilence(input) : null;
  // The events wait for no store.
  const kept = shown !== 'events';
  const unread = kept ? waitingForRecord(input.detail) : null;
  const unreadText = unread && noDataText(unread);
  const audit = usePartState('loki');
  const watched = isInstalled(input.sources.supervision);
  // Without a store, or without the audit of the packs, the events are Supervision's alone.
  const ofSupervision = store === null || onlySupervisionEvents(input, audit);
  const noLine =
    shown === 'all'
      ? noLineText(input, audit, 'page')
      : shown === 'events' && ofSupervision
        ? 'Supervision has no event of it.'
        : EMPTY[shown];
  const empty = (
    <EmptyState
      compact
      icon={History}
      title={unreadText ?? silence ?? noLine}
      description={unreadText === null ? undefined : (silence ?? undefined)}
    />
  );
  const events = (
    <Panel
      title={title}
      sub={
        store === null
          ? 'Events of this host, from the packs'
          : 'Notes, logbook and events of this host'
      }
      help={store === null ? undefined : <DemoBadge what="notes and logbook entries" />}
    >
      <div className="space-y-3">
        <JournalAdd host={host} onLogbook={onLogbook} />
        {store !== null && (
          <SegmentedControl
            aria-label="Show"
            size="sm"
            options={FILTERS}
            value={filter}
            onChange={setFilter}
          />
        )}
        {kept && <RefreshError error={heldError(reads.store, STORE_NAME)} />}
        {silence === null && <RefreshError error={heldError(reads.events, 'Supervision')} />}
        {unreadText !== null && lines.length > 0 && (
          <p className="text-sm text-(--color-text-secondary)">{unreadText}</p>
        )}
        {lines.length === 0 ? (
          shown === 'events' && !watched ? (
            <Needs part="loki" inCard>
              {empty}
            </Needs>
          ) : (
            empty
          )
        ) : (
          <JournalLines label={`${title} of ${host}`} lines={lines} now={input.now} />
        )}
      </div>
    </Panel>
  );
  return (
    <div className="space-y-4">
      {needsAudit(input) ? (
        <Needs part="loki" title={title}>
          {events}
        </Needs>
      ) : (
        events
      )}
      <Actions input={input} actions={actions} />
    </div>
  );
}
