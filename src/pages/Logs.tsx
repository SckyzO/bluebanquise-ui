import {
  EmptyState,
  LoadingState,
  LogViewer,
  PageHeader,
  TooltipHelp,
  type LogLine,
} from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { rangePhrase } from '../app/timeRange';
import { useTimeRange } from '../app/timeRangeContext';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { Panel } from '../components/Panel';
import { RefreshError } from '../components/RefreshError';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import { hostFilter, LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { LogDetail } from './logs/LogDetail';
import { LOG_FILTER_KEYS, logFilterParams, logFiltersFromParams } from './logs/filterParams';
import { LogFilters } from './logs/LogFilters';
import { useLogs } from './logs/useLogs';
import { useLogUnits } from './logs/useLogUnits';
import { useSettled } from './logs/useSettled';
import { LOKI_LEVELS } from './logs/levels';
import { MAX_LINES, toViewerLine, type LogFilters as Filters } from './logs/lines';
import { withParams } from '../app/withParams';
import { exploreUrl } from '../app/links';
import { toLogQL } from './logql';
import { formatClock, useTimeZone, zoneSuffix } from '../app/time';

const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

/** How long the text fields wait for the typing to stop before they ask the source again. */
const TYPING_DELAY_MS = 300;

/** The status says how far back the lines go when they leave out more than this share of the window. */
const LATE_SHARE = 0.1;

/** Before the answer, the viewer does not say that there is no line. */
const NOT_READ = { noLines: '' };

export function Logs() {
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const timeZone = useTimeZone();
  // The filters live in the URL: a reload or a shared link keeps them, and typing replaces the
  // entry. The range is the shared one (`?range=` too), and writing a filter leaves it as it is.
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  const { filters } = useMemo(
    () => logFiltersFromParams(new URLSearchParams(paramsKey)),
    [paramsKey]
  );
  const { range, rangeMs } = useTimeRange();
  const setFilters = useCallback(
    (next: Filters) =>
      setParams((current) => withParams(current, LOG_FILTER_KEYS, logFilterParams(next)), {
        replace: true,
      }),
    [setParams]
  );
  const [paused, setPaused] = useState(false);
  const [opened, setOpened] = useState<LogLine | null>(null);

  const groups = useMemo(() => [...new Set(hosts.map((h) => h.group))].sort(), [hosts]);
  const known = useLogUnits();
  // The unit of a link shows in the list, whatever the site has now.
  const units =
    filters.unit === '' || known.includes(filters.unit) ? known : [...known, filters.unit].sort();

  const rangeLabel = rangePhrase(range);
  const limitNote = `Loki is asked for at most ${LOG_QUERY_LIMIT} lines per query`;
  // Every level is no filter on levels.
  const levels = LOKI_LEVELS.every((l) => filters.levels.has(l))
    ? []
    : LOKI_LEVELS.filter((l) => filters.levels.has(l));
  const query: LogQuery = {
    host: filters.host,
    group: filters.group,
    unit: filters.unit,
    contains: filters.contains,
    levels,
    windowMs: rangeMs,
    limit: LOG_QUERY_LIMIT,
  };
  // The text fields ask the source once the typing in either settles, with one query for both;
  // the query shown follows every key.
  const typed = useMemo(
    () => ({ host: filters.host, contains: filters.contains }),
    [filters.host, filters.contains]
  );
  const settled = useSettled(typed, TYPING_DELAY_MS);
  const { lines, fresh, over, oldest, loading, error, stale, run } = useLogs(
    { ...query, ...settled },
    paused
  );
  // The run the view was on when it last followed: a run past it started while paused.
  const [followedRun, setFollowedRun] = useState(run);
  if (!paused && followedRun !== run) setFollowedRun(run);
  const viewerLines = useMemo(() => lines.map(toViewerLine), [lines]);
  const logql = toLogQL(query);
  // Where the window of the run starts. The query ran once, so its lines are measured against
  // that start, not against one that moves with the clock.
  const [runStart, setRunStart] = useState({ run, at: now - rangeMs });
  if (runStart.run !== run) setRunStart({ run, at: now - rangeMs });
  // The lines shown start well after the window does, and are not cut to the view's size.
  const startsLate =
    oldest !== null && lines.length < MAX_LINES && oldest - runStart.at > rangeMs * LATE_SHARE;

  const filterOn = (field: string, value: string) => {
    if (field === 'host') setFilters({ ...filters, host: value });
    else if (field === 'unit') setFilters({ ...filters, unit: value });
    else if (field === 'level' && LOKI_LEVELS.some((l) => l === value)) {
      setFilters({ ...filters, levels: new Set([value]) });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Logs"
        description="Loki, with the systemd journal of every host"
        actions={
          <>
            <TimeRangeControls paused={paused} onPaused={setPaused} />
            <SavedFilters page="logs" />
            <ExternalLinkButton label="Open in Explore" url={exploreUrl(links, logql)} />
          </>
        }
      />
      <Panel
        title="Host logs"
        help={<TooltipHelp text={limitNote} labels={{ label: limitNote }} />}
        sub="Filters apply to the lines below and to the LogQL query"
      >
        <div className="flex flex-col gap-4">
          <LogFilters
            filters={filters}
            onChange={setFilters}
            groups={groups}
            units={units}
            hostError={hostFilter(filters.host)?.error ?? null}
          />
          <p className="text-sm text-(--color-text-secondary)">
            <span className="sr-only">LogQL query: </span>
            <code className="font-mono break-all text-(--color-text-primary)">{logql}</code> for the{' '}
            {rangeLabel}
          </p>
          {error !== null ? (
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
              <RefreshError error={stale} />
              {/* The viewer counts the lines that come after the moment it was paused, and keeps that
                  moment when the lines are replaced. A paused view that asks again, and gets its
                  answer, starts over: it gets a new viewer. A followed one keeps its own. */}
              <LogViewer
                key={`${paused ? run - followedRun : 0}${paused && loading ? 'loading' : ''}`}
                aria-label="Host logs"
                timeZone={timeZone}
                labels={loading ? NOT_READ : undefined}
                lines={viewerLines}
                height="32rem"
                follow={!paused}
                onFollowChange={(follow) => setPaused(!follow)}
                search={filters.contains}
                onLineClick={setOpened}
              />
            </>
          )}
          <div
            role="status"
            aria-label="Lines shown"
            className="flex flex-wrap justify-between gap-2 text-sm text-(--color-text-secondary)"
          >
            {error === null && (
              <span>
                {timeZone === 'UTC' && 'Times in UTC. '}
                {lines.length} newest line{lines.length === 1 ? '' : 's'} of the {rangeLabel} shown,{' '}
                {MAX_LINES} at most
                {startsLate &&
                  `, back to ${formatClock(oldest, timeZone)}${zoneSuffix(timeZone)}`}.{' '}
                {paused
                  ? `Stopped, ${over ? `more than ${LOG_QUERY_LIMIT} new lines` : `${fresh} new line${fresh === 1 ? '' : 's'}`} since.`
                  : 'Following: new lines come in as Loki gets them.'}
              </span>
            )}
            <span>Click a line to open it, and filter on its host from there.</span>
          </div>
        </div>
      </Panel>
      <LogDetail line={opened} onClose={() => setOpened(null)} onFilter={filterOn} />
    </div>
  );
}
