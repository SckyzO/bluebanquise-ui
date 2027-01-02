import { LoadingState, LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useMemo, useState } from 'react';
import { useTimeZone } from '../../app/time';
import { withParams } from '../../app/withParams';
import { RefreshError } from '../../components/RefreshError';
import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import { LOG_LEVELS, type LogLevel } from '../../data/logLevels';
import { linesOfHost } from '../../data/logQuery';
import { LOG_FILTER_KEYS, logFiltersToParams } from '../logs/filterParams';
import { LevelChoice } from '../logs/LevelChoice';
import { toViewerLevel } from '../logs/levels';
import { askedLevels } from '../logs/lines';
import { useLogCounts } from '../logs/useLogCounts';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';
import { useHostLogs } from './useHostLogs';

/**
 * The last lines of the host in the last 24 h, of the levels chosen in the card: every one at each
 * visit. Its link opens the Logs section with those levels, on 24 h. The window is as high as its lines, and
 * no higher than the card, in which it then scrolls.
 */
export function LatestLogs({ host }: { host: string }) {
  const timeZone = useTimeZone();
  const [levels, setLevels] = useState<ReadonlySet<LogLevel>>(new Set(LOG_LEVELS));
  const asked = askedLevels({ levels });
  const { value, error, start } = useHostLogs(host, asked);
  // Not paused with the page: the lines of the card are not either.
  const counts = useLogCounts({ ...linesOfHost(host), windowMs: JOURNAL_DAY_MS }, false);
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
  const holdsDay = value?.oldest != null && start !== null && value.oldest.ts < start;
  const noLine = `No ${asked.length === 0 ? '' : `${asked.join(' or ')} `}line from ${host}`;
  return (
    <OverviewCard
      title="Logs"
      icon={SECTION_ICONS.logs}
      meta={
        <CardMeta>{`the last lines, 24 h${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}</CardMeta>
      }
      action={
        <SectionLink
          section="logs"
          // The lines of the card: no other filter that the address may keep of the section.
          toParams={(params) =>
            withParams(
              params,
              [...LOG_FILTER_KEYS, 'range'],
              logFiltersToParams({ ...linesOfHost(host), levels }, '24h')
            )
          }
        >
          Logs
        </SectionLink>
      }
      holds
    >
      <div className="flex h-full flex-col">
        <div className="mb-2 shrink-0">
          <LevelChoice levels={levels} counts={counts} onChange={setLevels} />
        </div>
        {value !== null && <RefreshError isShort error={error} className="mb-1" />}
        {value === null ? (
          error === null ? (
            <LoadingState compact title="Loading lines…" />
          ) : (
            <RefreshError isShort what="Could not read the logs" error={error} />
          )
        ) : rows.length === 0 ? (
          <p className="text-sm text-(--color-text-secondary)">
            {holdsDay ? `${noLine} in the last 24 h.` : `${noLine} in what Loki holds now.`}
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
