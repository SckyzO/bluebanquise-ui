import { EmptyState, LoadingState, type LogLine as ViewerLine } from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useMemo, useRef, useState, type ReactNode } from 'react';
import { formatClock, useTimeZone, zoneSuffix } from '../../app/time';
import { rangePhrase } from '../../app/timeRange';
import { useTimeRange } from '../../app/timeRangeContext';
import { LogLines } from '../../components/LogLines';
import { RefreshError } from '../../components/RefreshError';
import { useWindow } from '../../components/table/widths';
import { LOG_QUERY_LIMIT, type LogQuery } from '../../data/logQuery';
import type { LogLine } from '../../data/model';
import { isQuiet } from '../../data/outages';
import { selectNow, selectReads, useSnapshot } from '../../data/source';
import { LogDetail } from './LogDetail';
import { MAX_LINES, PHONE_LINES } from './lines';
import { MissingLines } from './MissingLines';
import { useLogs } from './useLogs';
import { usePauseOnScroll } from './usePauseOnScroll';

/** The status says how far back the lines go when they leave out more than this share of the window. */
const LATE_SHARE = 0.1;

/** Before the answer, the viewer does not say that there is no line. */
const NOT_READ = { noLines: '' };

/**
 * The lines of a query, followed while it is not paused, with what may be missing, what is shown,
 * and the panel of the line that is clicked.
 */
export function LogView({
  label,
  asked,
  instead,
  toLine,
  paused,
  onPaused,
  hint,
  onFilter,
}: {
  label: string;
  /** What Loki is asked. Null when nothing can match: there is no line, and it is not asked. */
  asked: LogQuery | null;
  /** Shown in place of the lines, when Loki is not asked. */
  instead?: ReactNode;
  /** The line as the viewer draws it. Keep the same function from one render to the next. */
  toLine: (line: LogLine) => ViewerLine;
  paused: boolean;
  onPaused: (paused: boolean) => void;
  /** What a click on a line does. */
  hint: string;
  /** A filter on one value of the line that is open. */
  onFilter: (field: string, value: string) => void;
}) {
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const timeZone = useTimeZone();
  const { range, rangeMs } = useTimeRange();
  const [opened, setOpened] = useState<ViewerLine | null>(null);
  const isAsked = instead === undefined;
  const {
    lines: held,
    fresh,
    over,
    oldest,
    loading,
    error,
    stale,
    missing,
    again,
    run,
  } = useLogs(isAsked ? asked : null, paused);
  // The run the view was on when it last followed: a run past it started while paused.
  const [followedRun, setFollowedRun] = useState(run);
  if (!paused && followedRun !== run) setFollowedRun(run);
  const { phone } = useWindow();
  const box = useRef<HTMLDivElement>(null);
  const foot = useRef<HTMLDivElement>(null);
  usePauseOnScroll({ lines: box, part: foot }, phone, paused, onPaused);
  const most = phone ? PHONE_LINES : MAX_LINES;
  const lines = useMemo(() => held.slice(-most), [held, most]);
  const viewerLines = useMemo(() => lines.map(toLine), [lines, toLine]);
  // Where the window of the answer starts. The query is asked once, so its lines are measured
  // against that start, not against one that moves with the clock. The answer may come long after
  // the run started: after a failure, or in a tab opened hidden.
  const answered = !loading && error === null;
  const [runStart, setRunStart] = useState({ run, answered, at: now - rangeMs });
  if (runStart.run !== run || runStart.answered !== answered) {
    setRunStart({ run, answered, at: now - rangeMs });
  }
  // The banner says when Loki goes silent, before the lines have failed.
  const { failure } = reads.audit;
  const isSilent = failure !== null && (failure.unsure || isQuiet(failure));
  // While paused the source may have left lines out, or not answer: the count may then be too low.
  const isSure = !over && stale === null && !isSilent;
  const newLines = `${fresh} new line${fresh === 1 ? '' : 's'} since`;
  let missed = newLines;
  if (!isSure && fresh === 0) missed = 'there may be new lines since';
  else if (!isSure && fresh < LOG_QUERY_LIMIT) missed = `at least ${newLines}`;
  else if (!isSure) missed = `more than ${LOG_QUERY_LIMIT} new lines since`;
  // The lines shown start well after the window does, and are not cut to the view's size.
  const startsLate =
    oldest !== null && lines.length < most && oldest - runStart.at > rangeMs * LATE_SHARE;

  return (
    <>
      <RefreshError error={stale} />
      <MissingLines missing={missing} lines={lines} most={most} onAgain={again} />
      {!isAsked ? (
        instead
      ) : error !== null ? (
        <EmptyState compact icon={ScrollText} title="The query failed" description={error} />
      ) : !loading && viewerLines.length === 0 ? (
        <EmptyState
          compact
          icon={ScrollText}
          title="No line matches these filters"
          description="Change the filters above."
        />
      ) : (
        <>
          {loading && <LoadingState compact title="Loading lines…" />}
          {/* The viewer counts the lines that come after the moment it was paused, and keeps that
                  moment when the lines are replaced. A paused view that asks again, and gets its
                  answer, starts over: it gets a new viewer. A followed one keeps its own. */}
          <div ref={box}>
            <LogLines
              key={`${paused ? run - followedRun : 0}${paused && loading ? 'loading' : ''}`}
              aria-label={label}
              phone={phone}
              isLoading={loading}
              timeZone={timeZone}
              labels={loading ? NOT_READ : undefined}
              lines={viewerLines}
              follow={!paused}
              onFollowChange={(follow) => onPaused(!follow)}
              search={asked?.contains}
              // The viewer goes to its active match, the first one by default, and so leaves the end
              // and stops (cosmos#941): the last one is the newest line.
              activeMatch={MAX_LINES}
              onLineClick={setOpened}
            />
          </div>
        </>
      )}
      <div
        ref={foot}
        role="status"
        aria-label="Lines shown"
        className="flex flex-wrap justify-between gap-2 text-sm text-(--color-text-secondary)"
      >
        {isAsked && error === null && (
          <span>
            {timeZone === 'UTC' && 'Times in UTC. '}
            {lines.length} newest line{lines.length === 1 ? '' : 's'} of the {rangePhrase(range)}{' '}
            shown, {most} at most
            {startsLate &&
              `, back to ${formatClock(oldest, timeZone)}${zoneSuffix(timeZone)}`}.{' '}
            {paused
              ? `Stopped, ${missed}.`
              : stale === null && !isSilent && 'Following: new lines come in as Loki gets them.'}
          </span>
        )}
        <span>{hint}</span>
      </div>
      <LogDetail line={opened} onClose={() => setOpened(null)} onFilter={onFilter} />
    </>
  );
}
