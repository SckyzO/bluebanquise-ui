import { ErrorState, LoadingState, LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { useTimeZone } from '../../app/time';
import { RefreshError } from '../../components/RefreshError';
import { toViewerLevel } from '../logs/levels';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useHostLogs } from './useHostLogs';

/**
 * The last lines of the host in the last 24 h, of every level, with the link to the Logs section.
 * The window is as high as its lines, and no higher than the card, in which it then scrolls.
 */
export function LatestLogs({ host }: { host: string }) {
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
        <CardMeta>{`the last lines, every level${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}</CardMeta>
      }
      action={<SectionLink section="logs">Logs</SectionLink>}
      holds
    >
      <div className="flex h-full flex-col">
        {value !== null && <RefreshError error={error} className="mb-1" />}
        {value === null ? (
          error === null ? (
            <LoadingState compact title="Loading lines…" />
          ) : (
            <ErrorState compact title="Could not read the logs" description={error} />
          )
        ) : rows.length === 0 ? (
          <p className="text-sm text-(--color-text-secondary)">
            {value.oldest === null
              ? `No line from ${host} in what Loki holds now.`
              : `No line from ${host} in the last 24 h.`}
          </p>
        ) : (
          <LogViewer
            aria-label={`Last lines of ${host}`}
            lines={rows}
            order="newest-first"
            columns={['time', 'level', 'source']}
            timeZone={timeZone}
            truncate
            height="auto"
            // Its lines shrink, and scroll, where they would be higher than the card.
            className="flex min-h-0 flex-col"
          />
        )}
      </div>
    </OverviewCard>
  );
}
