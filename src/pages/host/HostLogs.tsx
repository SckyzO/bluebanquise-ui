import { LogViewer, type LogViewerProps } from '@sckyzo/cosmos-react';
import { useMemo } from 'react';
import { exploreUrl } from '../../app/links';
import { useTimeZone } from '../../app/time';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { useConfig } from '../../config';
import type { LogLine } from '../../data/model';
import { toLogQL } from '../logql';
import { logHeight } from './logHeight';

const SHOWN = 200;

/** The Loki lines of the host, with the link that opens them in Explore. */
export function HostLogs({ host, logs }: { host: string; logs: LogLine[] }) {
  const { links } = useConfig();
  const timeZone = useTimeZone();
  const rows = useMemo<LogViewerProps['lines']>(
    () =>
      logs.slice(-SHOWN).map((l) => ({
        id: l.id,
        time: l.ts,
        level: l.level ?? undefined,
        source: l.unit ?? undefined,
        message: l.text,
      })),
    [logs]
  );
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm text-(--color-text-secondary)">
          {timeZone === 'UTC' && 'Times in UTC.'}
        </p>
        <ExternalLinkButton label="Explore" url={exploreUrl(links, toLogQL({ host }))} />
      </div>
      <LogViewer
        aria-label={`Logs of ${host}`}
        lines={rows}
        columns={['time', 'level', 'source']}
        timeZone={timeZone}
        height={logHeight(rows.length)}
      />
    </div>
  );
}
