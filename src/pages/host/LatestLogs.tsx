import { ErrorState, LoadingState, LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { CircleCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import type { LogLine } from '../../data/model';
import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import { toViewerLevel } from '../logs/levels';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useHostLogs } from './useHostLogs';

/**
 * Why the card has no line. "In the last 24 h" is claimed only when the lines Loki holds for the
 * host reach back that far; with fewer, or none, it says what it can see.
 */
function NoWarning({
  host,
  oldest,
  now,
}: {
  host: string;
  /** The oldest line of the host that Loki holds. */
  oldest: LogLine | null;
  now: number;
}) {
  if (oldest === null) {
    return (
      <p className="text-sm text-(--color-text-secondary)">
        No line from {host} in what Loki holds now.
      </p>
    );
  }
  if (oldest.ts > now - JOURNAL_DAY_MS) {
    return (
      <p className="text-sm text-(--color-text-secondary)">
        No warning or error in what Loki holds now.
      </p>
    );
  }
  return (
    <p className="flex items-center gap-1.5 text-sm text-(--color-text-secondary)">
      <CircleCheck aria-hidden className="size-4 text-green-600 dark:text-green-400" />
      No error in the last 24 h
    </p>
  );
}

/** The warnings and errors of the host in the last 24 h, the five newest, with the link to the Logs section. */
export function LatestLogs({ host, now }: { host: string; now: number }) {
  const timeZone = useTimeZone();
  const { value, error } = useHostLogs(host);
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      (value?.lines ?? []).map((l) => ({
        id: l.id,
        time: l.ts,
        level: toViewerLevel(l.level),
        source: l.unit ?? undefined,
        message: l.text,
      })),
    [value]
  );
  return (
    <OverviewCard
      title="Logs"
      icon={SECTION_ICONS.logs}
      meta={
        <CardMeta>{`warning and above, 24 h${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}</CardMeta>
      }
      action={<SectionLink section="logs">Logs</SectionLink>}
      fill
    >
      {value !== null && <RefreshError error={error} className="mb-1" />}
      {value === null ? (
        error === null ? (
          <LoadingState compact title="Loading lines…" />
        ) : (
          <ErrorState compact title="Could not read the logs" description={error} />
        )
      ) : rows.length === 0 ? (
        <NoWarning host={host} oldest={value.oldest} now={now} />
      ) : (
        <LogViewer
          aria-label={`Warnings and errors of ${host}`}
          lines={rows}
          order="newest-first"
          columns={['time', 'level', 'source']}
          timeZone={timeZone}
          truncate
          height="auto"
        />
      )}
    </OverviewCard>
  );
}
