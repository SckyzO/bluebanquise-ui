import { EmptyState, LogViewer, PageHeader, type LogLine } from '@sckyzo/cosmos-react';
import { ScrollText } from 'lucide-react';
import { useMemo, useState } from 'react';
import { ExternalLinkButton } from '../components/ExternalLinkButton';
import { Panel } from '../components/Panel';
import { useConfig } from '../config';
import { hostFilter } from '../data/logQuery';
import type { Snapshot } from '../data/model';
import { useSnapshot } from '../data/source';
import { LogDetail } from './logs/LogDetail';
import { LogFilters } from './logs/LogFilters';
import { LOKI_LEVELS } from './logs/levels';
import { MAX_LINES, selectLines, toViewerLine, type LogFilters as Filters } from './logs/lines';
import { exploreUrl } from '../app/links';
import { toLogQL } from './logql';

const selectLogs = (s: Snapshot) => s.logs;
const selectHosts = (s: Snapshot) => s.hosts;

const INITIAL: Filters = {
  host: '',
  group: '',
  unit: '',
  levels: new Set(LOKI_LEVELS),
  contains: '',
};

export function Logs() {
  const logs = useSnapshot(selectLogs);
  const hosts = useSnapshot(selectHosts);
  const { links } = useConfig();
  const [filters, setFilters] = useState(INITIAL);
  // When the view was paused; null while it is live.
  const [pausedAt, setPausedAt] = useState<number | null>(null);
  const [opened, setOpened] = useState<LogLine | null>(null);

  const groupOf = useMemo(() => new Map(hosts.map((h) => [h.name, h.group])), [hosts]);
  const groups = useMemo(() => [...new Set(groupOf.values())].sort(), [groupOf]);
  const units = useMemo(
    () => [...new Set(logs.flatMap((l) => (l.unit === null ? [] : [l.unit])))].sort(),
    [logs]
  );
  const { lines, fresh } = useMemo(
    () => selectLines(logs, groupOf, filters, pausedAt),
    [logs, groupOf, filters, pausedAt]
  );
  const viewerLines = useMemo(() => lines.map(toViewerLine), [lines]);

  const live = pausedAt === null;
  const setLive = (next: boolean) => setPausedAt(next ? null : (logs.at(-1)?.ts ?? 0));
  const logql = toLogQL({
    host: filters.host,
    group: filters.group,
    unit: filters.unit,
    contains: filters.contains,
    levels: LOKI_LEVELS.every((l) => filters.levels.has(l))
      ? []
      : LOKI_LEVELS.filter((l) => filters.levels.has(l)),
  });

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
        actions={<ExternalLinkButton label="Open in Explore" url={exploreUrl(links, logql)} />}
      />
      <Panel title="Host logs" sub="Filters apply to the lines below and to the LogQL query">
        <div className="flex flex-col gap-4">
          <LogFilters
            filters={filters}
            onChange={setFilters}
            groups={groups}
            units={units}
            hostError={hostFilter(filters.host)?.error ?? null}
            live={live}
            onLive={setLive}
          />
          <p className="text-sm text-(--color-text-secondary)">
            <span className="sr-only">LogQL query: </span>
            <code className="font-mono break-all text-(--color-text-primary)">{logql}</code>
          </p>
          {viewerLines.length === 0 ? (
            <EmptyState
              compact
              icon={ScrollText}
              title="No line matches these filters"
              description="Change the filters above."
            />
          ) : (
            <LogViewer
              aria-label="Host logs"
              lines={viewerLines}
              height="32rem"
              follow={live}
              onFollowChange={setLive}
              search={filters.contains}
              onOpenLine={setOpened}
            />
          )}
          <div
            role="status"
            aria-label="Lines shown"
            className="flex flex-wrap justify-between gap-2 text-sm text-(--color-text-secondary)"
          >
            <span>
              {lines.length} line{lines.length === 1 ? '' : 's'} shown, {MAX_LINES} at most
              {!live && ` · ${fresh} new line${fresh === 1 ? '' : 's'} while paused`}
            </span>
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
