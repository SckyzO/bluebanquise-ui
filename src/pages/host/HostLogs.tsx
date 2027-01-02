import { useEffect, useRef } from 'react';
import { exploreUrl } from '../../app/links';
import { useTimeRange } from '../../app/timeRangeContext';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { Panel } from '../../components/Panel';
import { useConfig } from '../../config';
import { logQueries } from '../../data/logql';
import { linesOfHost, LOG_QUERY_LIMIT, type LogQuery } from '../../data/logQuery';
import { LineFilters } from '../logs/LineFilters';
import { askedLevels, filterOn, toHostLine } from '../logs/lines';
import { LogLimitHelp, LogQueryLine } from '../logs/LogQueryLine';
import { LogView } from '../logs/LogView';
import { useLogCounts } from '../logs/useLogCounts';
import { useLogFilters } from '../logs/useLogFilters';
import { useLogUnits } from '../logs/useLogUnits';

/** A query on one host by its name needs no list of hosts. */
const NO_HOSTS = { group: () => [], rack: () => [] };

/**
 * The Loki lines of the host on the range of the page, with the filters of the Logs page that say
 * something of a host. They stop with the page, and the page with them when the reader scrolls back.
 */
export function HostLogs({
  host,
  paused,
  onPaused,
}: {
  host: string;
  paused: boolean;
  onPaused: (paused: boolean) => void;
}) {
  const { links, logs } = useConfig();
  const { range, rangeMs } = useTimeRange();
  const { filters, setFilters, settled } = useLogFilters();
  const units = useLogUnits(filters.unit);
  const query: LogQuery = {
    ...linesOfHost(host),
    unit: filters.unit,
    contains: filters.contains,
    levels: askedLevels(filters),
    windowMs: rangeMs,
    limit: LOG_QUERY_LIMIT,
  };
  // Asked with the text once it is typed, as the lines are.
  const asked = { ...query, contains: settled.contains };
  const counts = useLogCounts(asked, paused);
  const { run, shown } = logQueries(query, logs, NO_HOSTS);

  // A page stopped by a scroll goes again with the next section, whose charts it would hold; one
  // stopped by its button does not.
  const scrolled = useRef(false);
  useEffect(() => {
    if (!paused) scrolled.current = false;
  }, [paused]);
  useEffect(
    () => () => {
      if (scrolled.current) onPaused(false);
    },
    [onPaused]
  );

  return (
    <Panel
      title="Logs"
      wrap
      help={<LogLimitHelp />}
      action={
        <ExternalLinkButton label="Open in Explore" url={exploreUrl(links, logs, run, range)} />
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <LineFilters filters={filters} onChange={setFilters} units={units} counts={counts} />
        </div>
        {shown !== null && <LogQueryLine logql={shown} range={range} />}
        <LogView
          label={`Logs of ${host}`}
          asked={asked}
          search={filters.contains}
          toLine={toHostLine}
          paused={paused}
          onPaused={(next) => {
            scrolled.current = next;
            onPaused(next);
          }}
          hint="Click a line to open it."
          onFilter={(field, value) => setFilters(filterOn(filters, field, value))}
        />
      </div>
    </Panel>
  );
}
