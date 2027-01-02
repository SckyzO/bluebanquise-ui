import {
  EmptyState,
  LoadingState,
  PageHeader,
  TooltipHelp,
  type LogLine,
} from '@sckyzo/cosmos-react';
import { ScrollText, Server } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { rangePhrase } from '../app/timeRange';
import { useTimeRange } from '../app/timeRangeContext';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { LogLines } from '../components/LogLines';
import { NoDataYet } from '../components/NoDataYet';
import { Panel } from '../components/Panel';
import { RefreshError } from '../components/RefreshError';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { SavedFilters } from '../components/SavedFilters';
import { useWindow } from '../components/table/widths';
import { useConfig } from '../config';
import { LOG_LEVELS } from '../data/logLevels';
import { hostsOfIn, logQueries } from '../data/logql';
import { hostFilter, LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import { waitingForHosts } from '../data/noData';
import { isQuiet } from '../data/outages';
import { selectHosts, selectNow, selectReads, useSnapshot } from '../data/source';
import { compare } from '../data/units';
import { LogDetail } from './logs/LogDetail';
import { LOG_FILTER_KEYS, logFilterParams, logFiltersFromParams } from './logs/filterParams';
import { LogFilters } from './logs/LogFilters';
import { MissingLines } from './logs/MissingLines';
import { useLogs } from './logs/useLogs';
import { useLogUnits } from './logs/useLogUnits';
import { useSettled } from './logs/useSettled';
import { MAX_LINES, PHONE_LINES, toViewerLine, type LogFilters as Filters } from './logs/lines';
import { withParams } from '../app/withParams';
import { exploreUrl } from '../app/links';
import { formatClock, useTimeZone, zoneSuffix } from '../app/time';

/** How long the text fields wait for the typing to stop before they ask the source again. */
const TYPING_DELAY_MS = 300;

/** The status says how far back the lines go when they leave out more than this share of the window. */
const LATE_SHARE = 0.1;

/** Before the answer, the viewer does not say that there is no line. */
const NOT_READ = { noLines: '' };

export function Logs() {
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const reads = useSnapshot(selectReads);
  const { links, logs } = useConfig();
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
  // The rack of a link shows in its list, whatever the inventory has now.
  const racks = useMemo(() => {
    const names = new Set(hosts.flatMap((h) => h.rack ?? []));
    if (filters.rack !== '') names.add(filters.rack);
    return [...names].sort(compare);
  }, [hosts, filters.rack]);
  const known = useLogUnits();
  // The unit of a link shows in the list, whatever the site has now.
  const units =
    filters.unit === '' || known.includes(filters.unit) ? known : [...known, filters.unit].sort();

  const rangeLabel = rangePhrase(range);
  const limitNote = `Loki is asked for at most ${LOG_QUERY_LIMIT} lines per query`;
  // Every level is no filter on levels.
  const levels = LOG_LEVELS.every((l) => filters.levels.has(l))
    ? []
    : LOG_LEVELS.filter((l) => filters.levels.has(l));
  const query: LogQuery = {
    host: filters.host,
    group: filters.group,
    rack: filters.rack,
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
  const asked = { ...query, ...settled };
  const hostsOf = useMemo(() => hostsOfIn(hosts), [hosts]);
  const { run: parts, shown: askedLogql, error: tooMany } = logQueries(asked, logs, hostsOf);
  // The names of its hosts stand for a rack, and for a group on a site with no label for it.
  const byNames = filters.rack !== '' || (filters.group !== '' && logs.labels.group === null);
  const waiting = byNames ? waitingForHosts(reads) : null;
  const isAsked = parts.length > 0 && waiting === null;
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
  const most = phone ? PHONE_LINES : MAX_LINES;
  const lines = useMemo(() => held.slice(-most), [held, most]);
  const viewerLines = useMemo(() => lines.map(toViewerLine), [lines]);
  const { run: typedParts, shown: logql } = logQueries(query, logs, hostsOf);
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

  const filterOn = (field: string, value: string) => {
    if (field === 'host') setFilters({ ...filters, host: value });
    else if (field === 'unit') setFilters({ ...filters, unit: value });
    else if (field === 'level') {
      setFilters({ ...filters, levels: new Set(LOG_LEVELS.filter((l) => l === value)) });
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        as="h1"
        title="Logs"
        description="Loki, with the logs of every host"
        actions={
          <>
            <TimeRangeControls paused={paused} onPaused={setPaused} />
            <SavedFilters page="logs" />
            <ExternalLinkButton
              label="Open in Explore"
              url={exploreUrl(links, logs, waiting === null ? typedParts : [], range)}
            />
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
            racks={racks}
            units={units}
            hostError={hostFilter(filters.host)?.error ?? null}
          />
          {logql !== null && (
            <p className="text-sm text-(--color-text-secondary)">
              <span className="sr-only">LogQL query: </span>
              <code className="font-mono break-all text-(--color-text-primary)">{logql}</code> for
              the {rangeLabel}
            </p>
          )}
          <RefreshError error={stale} />
          <MissingLines missing={missing} lines={lines} most={most} onAgain={again} />
          {waiting !== null ? (
            <NoDataYet waiting={waiting} />
          ) : tooMany !== null ? (
            <EmptyState compact icon={Server} title={tooMany.title} description={tooMany.text} />
          ) : askedLogql === null ? (
            <EmptyState
              compact
              icon={Server}
              title="No host matches these filters, so Loki is not asked."
            />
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
              <LogLines
                key={`${paused ? run - followedRun : 0}${paused && loading ? 'loading' : ''}`}
                aria-label="Host logs"
                phone={phone}
                isLoading={loading}
                timeZone={timeZone}
                labels={loading ? NOT_READ : undefined}
                lines={viewerLines}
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
            {error === null && tooMany === null && waiting === null && logql !== null && (
              <span>
                {timeZone === 'UTC' && 'Times in UTC. '}
                {lines.length} newest line{lines.length === 1 ? '' : 's'} of the {rangeLabel} shown,{' '}
                {most} at most
                {startsLate &&
                  `, back to ${formatClock(oldest, timeZone)}${zoneSuffix(timeZone)}`}.{' '}
                {paused
                  ? `Stopped, ${missed}.`
                  : stale === null &&
                    !isSilent &&
                    'Following: new lines come in as Loki gets them.'}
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
