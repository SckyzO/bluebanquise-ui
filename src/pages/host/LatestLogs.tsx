import { EmptyState } from '@sckyzo/cosmos-react';
import { FileText } from 'lucide-react';
import { formatClock, useTimeZone } from '../../app/time';
import { Panel } from '../../components/Panel';
import type { LogLine } from '../../data/model';
import { TabLink } from './TabLink';
import type { HostTab } from './tabs';

const SHOWN = 3;

/** The three newest Loki lines of the host, newest first, with the link to the Logs tab. */
export function LatestLogs({
  host,
  logs,
  onTab,
}: {
  host: string;
  /** The lines of the host, oldest first. */
  logs: LogLine[];
  onTab: (tab: HostTab) => void;
}) {
  const timeZone = useTimeZone();
  const action = (
    <TabLink tab="logs" onTab={onTab} className="text-sm">
      Logs tab
    </TabLink>
  );
  if (logs.length === 0) {
    return (
      <Panel title="Latest logs" action={action} fill>
        <EmptyState
          compact
          icon={FileText}
          title={`No line from ${host} in what Loki holds now.`}
        />
      </Panel>
    );
  }
  return (
    <Panel
      title="Latest logs"
      sub={`Loki, newest first${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}
      action={action}
      fill
    >
      <ul className="space-y-2 text-sm">
        {logs
          .slice(-SHOWN)
          .reverse()
          .map((line) => (
            <li key={line.id} className="flex gap-2">
              <span className="shrink-0 font-mono text-(--color-text-secondary)">
                {formatClock(line.ts, timeZone)}
              </span>
              {line.unit !== null && (
                <span className="shrink-0 font-mono text-(--color-text-secondary)">
                  {line.unit}
                </span>
              )}
              <span className="min-w-0 break-words">{line.text}</span>
            </li>
          ))}
      </ul>
    </Panel>
  );
}
