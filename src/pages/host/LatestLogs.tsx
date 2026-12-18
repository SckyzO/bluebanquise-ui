import { EmptyState } from '@sckyzo/cosmos-react';
import { FileText } from 'lucide-react';
import { formatClock, useTimeZone } from '../../app/time';
import type { LogLine } from '../../data/model';
import { CardMeta, OverviewCard } from './OverviewCard';
import { SectionLink } from './SectionLink';
import { SECTION_ICONS } from './sections';

const SHOWN = 3;

/** The three newest Loki lines of the host, newest first, with the link to the Logs section. */
export function LatestLogs({
  host,
  logs,
}: {
  host: string;
  /** The lines of the host, oldest first. */
  logs: LogLine[];
}) {
  const timeZone = useTimeZone();
  const action = <SectionLink section="logs">Logs</SectionLink>;
  if (logs.length === 0) {
    return (
      <OverviewCard title="Latest logs" icon={SECTION_ICONS.logs} action={action} fill>
        <EmptyState
          compact
          icon={FileText}
          title={`No line from ${host} in what Loki holds now.`}
        />
      </OverviewCard>
    );
  }
  return (
    <OverviewCard
      title="Latest logs"
      icon={SECTION_ICONS.logs}
      meta={
        <CardMeta>{`Loki, newest first${timeZone === 'UTC' ? '. Times in UTC.' : ''}`}</CardMeta>
      }
      action={action}
      fill
    >
      {/* One line per entry, cut at the card's edge: the whole line stays in the DOM and in its title. */}
      <ul className="font-mono text-xs leading-relaxed">
        {logs
          .slice(-SHOWN)
          .reverse()
          .map((line) => {
            const time = formatClock(line.ts, timeZone);
            const whole = [time, line.unit, line.text].filter((part) => part !== null).join(' ');
            return (
              <li key={line.id} title={whole} className="truncate">
                <span className="text-(--color-text-secondary)">
                  {line.unit === null ? time : `${time} ${line.unit}`}
                </span>{' '}
                {line.text}
              </li>
            );
          })}
      </ul>
    </OverviewCard>
  );
}
