import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { CircleCheck } from 'lucide-react';
import { useMemo } from 'react';
import { useTimeZone } from '../../app/time';
import type { LogLine } from '../../data/model';
import { JOURNAL_DAY_MS } from '../../data/hostJournal';
import { cardLogs } from './cardLogs';
import { logHeight } from './logHeight';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

/**
 * Why the card has no line. "In the last 24 h" is claimed only when the lines Loki holds for the
 * host reach back that far; with fewer, or none, it says what it can see.
 */
function NoWarning({ host, logs, now }: { host: string; logs: LogLine[]; now: number }) {
  if (logs.length === 0) {
    return (
      <p className="text-sm text-(--color-text-secondary)">
        No line from {host} in what Loki holds now.
      </p>
    );
  }
  const reachesDay = logs.some((l) => l.ts <= now - JOURNAL_DAY_MS);
  if (!reachesDay) {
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
export function LatestLogs({
  host,
  logs,
  now,
}: {
  host: string;
  /** The lines of the host, oldest first. */
  logs: LogLine[];
  now: number;
}) {
  const timeZone = useTimeZone();
  const kept = useMemo(() => cardLogs(logs, now), [logs, now]);
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      kept.map((l) => ({
        id: l.id,
        time: l.ts,
        level: l.level ?? undefined,
        source: l.unit ?? undefined,
        message: l.text,
      })),
    [kept]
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
      {kept.length === 0 ? (
        <NoWarning host={host} logs={logs} now={now} />
      ) : (
        <LogViewer
          aria-label={`Warnings and errors of ${host}`}
          lines={rows}
          order="newest-first"
          columns={['time', 'level', 'source']}
          timeZone={timeZone}
          height={logHeight(rows.length, 1)}
        />
      )}
    </OverviewCard>
  );
}
