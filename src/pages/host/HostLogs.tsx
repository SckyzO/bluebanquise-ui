import { EmptyState, LoadingState, LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useMemo } from 'react';
import { exploreUrl } from '../../app/links';
import { useTimeZone } from '../../app/time';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { RefreshError } from '../../components/RefreshError';
import { useConfig } from '../../config';
import { LOG_QUERY_LIMIT } from '../../data/logQuery';
import { toLogQL } from '../logql';
import { useLogs } from '../logs/useLogs';
import { logHeight } from './logHeight';

const SHOWN = 200;

/**
 * The Loki lines of the host on the range of the page, followed while it is not paused, with the
 * link that opens them in Explore.
 */
export function HostLogs({ host, paused }: { host: string; paused: boolean }) {
  const { links } = useConfig();
  const timeZone = useTimeZone();
  const { rangeMs } = useTimeRange();
  const { lines, loading, error, stale } = useLogs(
    {
      host: '',
      only: host,
      group: '',
      unit: '',
      levels: [],
      contains: '',
      windowMs: rangeMs,
      limit: LOG_QUERY_LIMIT,
    },
    paused
  );
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      lines.slice(-SHOWN).map((l) => ({
        id: l.id,
        time: l.ts,
        level: l.level ?? undefined,
        source: l.unit ?? undefined,
        message: l.text,
      })),
    [lines]
  );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-(--color-text-secondary)">
          {timeZone === 'UTC' && 'Times in UTC.'}
        </p>
        <ExternalLinkButton label="Explore" url={exploreUrl(links, toLogQL({ host }))} />
      </div>
      {error !== null ? (
        <EmptyState compact icon={ScrollText} title="The query failed" description={error} />
      ) : loading ? (
        <LoadingState compact title="Loading lines…" />
      ) : (
        <>
          <RefreshError error={stale} />
          <LogViewer
            aria-label={`Logs of ${host}`}
            lines={rows}
            columns={['time', 'level', 'source']}
            timeZone={timeZone}
            height={logHeight(rows.length)}
          />
        </>
      )}
    </div>
  );
}
