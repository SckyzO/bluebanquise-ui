import {
  EmptyState,
  LoadingState,
  LogViewer,
  PageHeader,
  type LogLine,
} from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { Panel } from '../components/Panel';
import { SavedFilters } from '../components/SavedFilters';
import { useConfig } from '../config';
import { hostFilter, LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { LogDetail } from './logs/LogDetail';
import { LOG_FILTER_KEYS, logFiltersFromParams, logFiltersToParams } from './logs/filterParams';
import { LogFilters } from './logs/LogFilters';
import { RANGES } from './logs/ranges';
import { TimeControls } from './logs/TimeControls';
import { useLogs } from './logs/useLogs';
import { useSettled } from './logs/useSettled';
import { LOKI_LEVELS } from './logs/levels';
import { MAX_LINES, toViewerLine, type LogFilters as Filters } from './logs/lines';
import { useUrlDraft } from './useUrlDraft';
import { withParams } from './withParams';
import { exploreUrl } from '../app/links';
import { toLogQL } from './logql';
import { formatClock, useTimeZone } from '../app/time';

const selectLogs = (s: Snapshot) => s.logs;
const selectHosts = (s: Snapshot) => s.hosts;
const selectNow = (s: Snapshot) => s.now;

/** How long the text fields wait for the typing to stop before they ask the source again. */
const TYPING_DELAY_MS = 300;

/** The status says how far back the lines go when they leave out more than this share of the window. */
const LATE_SHARE = 0.1;

export function Logs() {
  const logs = useSnapshot(selectLogs);
  const hosts = useSnapshot(selectHosts);
  const now = useSnapshot(selectNow);
  const { links } = useConfig();
  const timeZone = useTimeZone();
  // The filters and the time range live in the URL: a reload or a shared link keeps them, and
  // typing replaces the entry.
  const [params, setParams] = useSearchParams();
  const paramsKey = params.toString();
  const { filters: inUrl, range } = useMemo(
    () => logFiltersFromParams(new URLSearchParams(paramsKey)),
    [paramsKey]
  );
  const update = useCallback(
    (next: Filters, nextRange: string) =>
      setParams(
        (current) => withParams(current, LOG_FILTER_KEYS, logFiltersToParams(next, nextRange)),
        { replace: true }
      ),
    [setParams]
  );
  // The two text fields keep a draft, so that the keys typed never wait for the router.
  const writeText = (field: 'host' | 'contains') => (value: string) =>
    setParams(
      (current) => {
        const now = logFiltersFromParams(current);
        return withParams(
          current,
          LOG_FILTER_KEYS,
          logFiltersToParams({ ...now.filters, [field]: value }, now.range)
        );
      },
      { replace: true }
    );
  const [host, setHost] = useUrlDraft(inUrl.host, writeText('host'));
  const [contains, setContains] = useUrlDraft(inUrl.contains, writeText('contains'));
  const filters = useMemo(() => ({ ...inUrl, host, contains }), [inUrl, host, contains]);
  const setFilters = (next: Filters) => {
    if (next.host !== filters.host) setHost(next.host);
    else if (next.contains !== filters.contains) setContains(next.contains);
    else update(next, range);
  };
  const setRange = (next: string) => update(filters, next);
  const [paused, setPaused] = useState(false);
  const [opened, setOpened] = useState<LogLine | null>(null);

  const groups = useMemo(() => [...new Set(hosts.map((h) => h.group))].sort(), [hosts]);
  const units = useMemo(
    () => [...new Set(logs.flatMap((l) => (l.unit === null ? [] : [l.unit])))].sort(),
    [logs]
  );

  const span = RANGES.find((r) => r.value === range) ?? RANGES[1]!;
  const rangeLabel = span.label.toLowerCase();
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
    windowMs: span.ms,
    limit: LOG_QUERY_LIMIT,
  };
  // The text fields ask the source once the typing in either settles, with one query for both;
  // the query shown follows every key.
  const typed = useMemo(
    () => ({ host: filters.host, contains: filters.contains }),
    [filters.host, filters.contains]
  );
  const settled = useSettled(typed, TYPING_DELAY_MS);
  const { lines, fresh, oldest, loading, error, run } = useLogs({ ...query, ...settled }, paused);
  // The run the view was on when it last followed: a run past it started while paused.
  const [followedRun, setFollowedRun] = useState(run);
  if (!paused && followedRun !== run) setFollowedRun(run);
  const viewerLines = useMemo(() => lines.map(toViewerLine), [lines]);
  const logql = toLogQL(query);
  // Where the window of the run starts. The query ran once, so its lines are measured against
  // that start, not against one that moves with the clock.
  const [runStart, setRunStart] = useState({ run, at: now - span.ms });
  if (runStart.run !== run) setRunStart({ run, at: now - span.ms });
  // The lines shown start well after the window does, and are not cut to the view's size.
  const startsLate =
    oldest !== null && lines.length < MAX_LINES && oldest - runStart.at > span.ms * LATE_SHARE;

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
          <div className="flex flex-wrap items-center gap-2">
            <SavedFilters page="logs" />
            <ExternalLinkButton label="Open in Explore" url={exploreUrl(links, logql)} />
          </div>
        }
      />
      <Panel
        title="Host logs"
        sub="Filters apply to the lines below and to the LogQL query"
        action={
          <TimeControls range={range} onRange={setRange} paused={paused} onPaused={setPaused} />
        }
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
            <code className="font-mono break-all text-(--color-text-primary)">{logql}</code>
            <span>
              {' '}
              · over the {rangeLabel}, {LOG_QUERY_LIMIT} lines at most per query
            </span>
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
              {/* The viewer counts the lines that come after the moment it was paused, and keeps that
                  moment when the lines are replaced. A paused view that asks again, and gets its
                  answer, starts over: it gets a new viewer. A followed one keeps its own. */}
              <LogViewer
                key={`${paused ? run - followedRun : 0}${paused && loading ? 'loading' : ''}`}
                aria-label="Host logs"
                timeZone={timeZone}
                lines={viewerLines}
                height="32rem"
                follow={!paused}
                onFollowChange={(follow) => setPaused(!follow)}
                search={filters.contains}
                onOpenLine={setOpened}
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
                {lines.length} newest line{lines.length === 1 ? '' : 's'} of the {rangeLabel} shown,{' '}
                {MAX_LINES} at most
                {startsLate && ` · back to ${formatClock(oldest, timeZone)}`}
                {' · '}
                {paused
                  ? `stopped, ${fresh} new line${fresh === 1 ? '' : 's'} since`
                  : 'following: new lines come in as Loki gets them'}
              </span>
            )}
            <span>
              Newest at the bottom · expand a line and open its details to filter on its host
            </span>
          </div>
        </div>
      </Panel>
      <LogDetail line={opened} onClose={() => setOpened(null)} onFilter={filterOn} />
    </div>
  );
}
