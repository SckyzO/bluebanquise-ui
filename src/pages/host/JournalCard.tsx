import { DemoBadge } from '../../components/DemoBadge';
import { RefreshError } from '../../components/RefreshError';
import { cardLines, eventsSilence, journalOf, noLineText } from '../../data/hostJournal';
import { noDataText, STORE_NAME, waitingForRecord } from '../../data/noData';
import type { HostInput } from '../../data/production';
import { heldError } from '../../data/refreshError';
import type { OpenLogbook } from './HostActionDialogs';
import { JournalAdd } from './JournalAdd';
import { JournalLines } from './JournalLines';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS, SECTION_LABELS } from './sections';
import { useAudit } from './useAudit';

/**
 * The host's Journal on the Overview: the add field, then the lines of the last 24 h, eight at
 * most, with a link to the whole Journal. `input.now` sets the 24 h window. While the store has not
 * answered, it says so whatever the packs gave.
 * With no line, it says that nothing happened only when no event can be missing: while Supervision
 * or the audit of the packs has not answered, or the audit is cut, it says so under the lines it has.
 */
export function JournalCard({ input, onLogbook }: { input: HostInput; onLogbook: OpenLogbook }) {
  const host = input.detail.host.name;
  const { reads } = input.detail;
  const title = SECTION_LABELS.journal;
  const lines = cardLines(journalOf(input), input.now);
  const silence = eventsSilence(input);
  const unread = waitingForRecord(input.detail);
  const audit = useAudit();
  return (
    <OverviewCard
      title={title}
      fill
      icon={SECTION_ICONS.journal}
      meta={<CardMeta>notes, logbook, events · 24 h</CardMeta>}
      action={
        <span className="flex items-center gap-2">
          <DemoBadge what="notes and logbook entries" />
          <SectionLink section="journal" aria-label="All journal lines">
            All
          </SectionLink>
        </span>
      }
    >
      <div className="space-y-3">
        <JournalAdd host={host} onLogbook={onLogbook} />
        <RefreshError error={heldError(reads.store, STORE_NAME)} />
        {silence === null && <RefreshError error={heldError(reads.events, 'Supervision')} />}
        <RefreshError error={audit.error} />
        {unread !== null && (
          <p className="text-sm text-(--color-text-secondary)">{noDataText(unread)}</p>
        )}
        {lines.length === 0 ? (
          (silence !== null || (unread === null && audit.gap === null)) && (
            <p className="text-sm text-(--color-text-secondary)">
              {silence ?? noLineText(input, audit.hasAudit, 'card')}
            </p>
          )
        ) : (
          <>
            <JournalLines label={`${title} of ${host}`} lines={lines} now={input.now} />
            {silence !== null && <p className="text-sm text-(--color-text-secondary)">{silence}</p>}
          </>
        )}
        {audit.gap !== null && <p className="text-sm text-(--color-text-secondary)">{audit.gap}</p>}
      </div>
    </OverviewCard>
  );
}
