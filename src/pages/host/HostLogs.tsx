import { EmptyState, LoadingState, LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useMemo } from 'react';
import { exploreUrl } from '../../app/links';
import { useTimeZone } from '../../app/time';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { RefreshError } from '../../components/RefreshError';
import { useConfig } from '../../config';
import { hostQuery } from '../../data/logql';
import { linesOfHost, LOG_QUERY_LIMIT } from '../../data/logQuery';
import { toViewerLevel } from '../logs/levels';
import { MissingLines } from '../logs/MissingLines';
import { useLogs } from '../logs/useLogs';
import { logHeight } from './logHeight';

const SHOWN = 200;

/**
 * The Loki lines of the host on the range of the page, followed while it is not paused, with the
 * link that opens them in Explore.
 */
export function HostLogs({ host, paused }: { host: string; paused: boolean }) {
  const { links, logs } = useConfig();
  const timeZone = useTimeZone();
  const { range, rangeMs } = useTimeRange();
  const { lines, loading, error, stale, missing, again } = useLogs(
    { ...linesOfHost(host), windowMs: rangeMs, limit: LOG_QUERY_LIMIT },
    paused
  );
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      lines.slice(-SHOWN).map((l) => ({
        id: l.id,
        time: l.ts,
        level: toViewerLevel(l.level),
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
        <ExternalLinkButton
          label="Explore"
          url={exploreUrl(links, logs, hostQuery(host, logs), range)}
        />
      </div>
      {error !== null ? (
        <EmptyState compact icon={ScrollText} title="The query failed" description={error} />
      ) : loading ? (
        <LoadingState compact title="Loading lines…" />
      ) : (
        <>
          <RefreshError error={stale} />
          <MissingLines missing={missing} lines={lines} most={SHOWN} onAgain={again} />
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
