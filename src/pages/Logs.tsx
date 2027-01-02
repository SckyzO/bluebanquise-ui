import { EmptyState } from '@sckyzo/cosmos-react';
import { Server } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { exploreUrl } from '../app/links';
import { useTimeRange } from '../app/timeRangeContext';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { NoDataYet } from '../components/NoDataYet';
import { Panel } from '../components/Panel';
import { SavedFilters } from '../components/SavedFilters';
import { TimeRangeControls } from '../components/TimeRangeControls';
import { useConfig } from '../config';
import { hostsOfIn, logQueries } from '../data/logql';
import { hostFilter, LOG_QUERY_LIMIT, type LogQuery } from '../data/logQuery';
import { waitingForHosts } from '../data/noData';
import { selectHosts, selectReads, useSnapshot } from '../data/source';
import { compare } from '../data/units';
import { askedLevels, filterOn, toViewerLine } from './logs/lines';
import { LogFilters } from './logs/LogFilters';
import { LogLimitHelp, LogQueryLine } from './logs/LogQueryLine';
import { LogView } from './logs/LogView';
import { COUNT_LIMIT_MS, COUNTED_MS, useLogCounts } from './logs/useLogCounts';
import { useLogFilters } from './logs/useLogFilters';
import { useLogUnits } from './logs/useLogUnits';
import { PageHead } from '../components/PageHead';
import { PageFrame } from '../components/PageFrame';

export function Logs() {
  const hosts = useSnapshot(selectHosts);
  const reads = useSnapshot(selectReads);
  const { links, logs } = useConfig();
  const { filters, setFilters, settled } = useLogFilters();
  const { range, rangeMs } = useTimeRange();
  const [paused, setPaused] = useState(false);

  const groups = useMemo(() => [...new Set(hosts.map((h) => h.group))].sort(), [hosts]);
  // The rack of a link shows in its list, whatever the inventory has now.
  const racks = useMemo(() => {
    const names = new Set(hosts.flatMap((h) => h.rack ?? []));
    if (filters.rack !== '') names.add(filters.rack);
    return [...names].sort(compare);
  }, [hosts, filters.rack]);
  const units = useLogUnits(filters.unit);

  const query: LogQuery = {
    host: filters.host,
    group: filters.group,
    rack: filters.rack,
    unit: filters.unit,
    contains: filters.contains,
    levels: askedLevels(filters),
    windowMs: rangeMs,
    limit: LOG_QUERY_LIMIT,
  };
  // The query shown follows every key.
  const asked = { ...query, ...settled };
  const hostsOf = useMemo(() => hostsOfIn(hosts), [hosts]);
  const { run: parts, shown: askedLogql, error: tooMany } = logQueries(asked, logs, hostsOf);
  // The names of its hosts stand for a rack, and for a group on a site with no label for it.
  const byNames = filters.rack !== '' || (filters.group !== '' && logs.labels.group === null);
  const waiting = byNames ? waitingForHosts(reads) : null;
  let instead: ReactNode;
  if (waiting !== null) instead = <NoDataYet waiting={waiting} />;
  else if (tooMany !== null) {
    instead = <EmptyState compact icon={Server} title={tooMany.title} description={tooMany.text} />;
  } else if (askedLogql === null) {
    instead = (
      <EmptyState
        compact
        icon={Server}
        title="No host matches these filters, so Loki is not asked."
      />
    );
  }
  const counts = useLogCounts(
    parts.length > 0 && rangeMs <= COUNTED_MS ? asked : null,
    paused,
    COUNT_LIMIT_MS
  );
  const { run: typedParts, shown: logql } = logQueries(query, logs, hostsOf);
  return (
    <PageFrame>
      <PageHead
        title="Logs"
        description="Loki, with the logs of every host"
        settings={
          <>
            <TimeRangeControls paused={paused} onPaused={setPaused} />
            <SavedFilters page="logs" />
          </>
        }
        links={
          <ExternalLinkButton
            isInHead
            label="Open in Explore"
            url={exploreUrl(links, logs, waiting === null ? typedParts : [], range)}
          />
        }
      />
      <Panel
        title="Host logs"
        help={<LogLimitHelp isCluster />}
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
            counts={counts}
          />
          {logql !== null && <LogQueryLine logql={logql} range={range} />}
          <LogView
            label="Host logs"
            asked={parts.length > 0 ? asked : null}
            instead={instead}
            toLine={toViewerLine}
            paused={paused}
            onPaused={setPaused}
            hint="Click a line to open it, and filter on its host from there."
            onFilter={(field, value) => setFilters(filterOn(filters, field, value))}
          />
        </div>
      </Panel>
    </PageFrame>
  );
}
