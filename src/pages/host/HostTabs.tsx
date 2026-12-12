import { Card, LogViewer, Tabs, type LogViewerProps } from '@sckyzo/cosmos-react';
import { FileText, Terminal } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Console } from '../../components/Console';
import { useConfig } from '../../config';
import type { ConsoleLine, LogLine } from '../../data/model';
import { ExternalLinkButton } from '../../components/ExternalLinkButton';
import { exploreUrl } from '../../app/links';
import { toLogQL } from '../logql';

const SHOWN = 200;

/** The height of the log viewer: 4 to 16 lines of 1.375 rem, and 1 rem of padding. */
// A pure function, exported for its test: it does not break the refresh of the component.
// eslint-disable-next-line react-refresh/only-export-components
export function logHeight(count: number): string {
  return `${Math.min(Math.max(count, 4), 16) * 1.375 + 1}rem`;
}

/** The Loki logs of the host and its conman console. */
export function HostTabs({
  host,
  logs,
  console: lines,
}: {
  host: string;
  /** The lines of the host, oldest first. */
  logs: LogLine[];
  console: ConsoleLine[];
}) {
  const { links } = useConfig();
  const [tab, setTab] = useState('logs');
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
    <section aria-label="Logs and console">
      <Card padding="none">
        <Tabs value={tab} onChange={setTab}>
          <div className="flex items-center justify-between gap-2 pe-3">
            <Tabs.List>
              <Tabs.Trigger value="logs" icon={FileText}>
                Logs
              </Tabs.Trigger>
              <Tabs.Trigger value="console" icon={Terminal}>
                Console
              </Tabs.Trigger>
            </Tabs.List>
            <ExternalLinkButton label="Explore" url={exploreUrl(links, toLogQL({ host }))} />
          </div>
          <Tabs.Panel value="logs" className="p-3">
            <LogViewer
              aria-label={`Logs of ${host}`}
              lines={rows}
              columns={['time', 'level', 'source']}
              height={logHeight(rows.length)}
            />
          </Tabs.Panel>
          <Tabs.Panel value="console" className="p-3">
            <Console host={host} lines={lines} />
          </Tabs.Panel>
        </Tabs>
      </Card>
    </section>
  );
}
