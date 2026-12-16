import { Card, Tabs } from '@sckyzo/cosmos-react';
import { FileText, Terminal } from 'lucide-react';
import { useState } from 'react';
import { Console } from '../../components/Console';
import type { ConsoleLine, LogLine } from '../../data/model';
import { HostLogs } from '../host/HostLogs';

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
  const [tab, setTab] = useState('logs');
  return (
    <section aria-label="Logs and console">
      <Card padding="none">
        <Tabs value={tab} onChange={setTab}>
          <Tabs.List>
            <Tabs.Trigger value="logs" icon={FileText}>
              Logs
            </Tabs.Trigger>
            <Tabs.Trigger value="console" icon={Terminal}>
              Console
            </Tabs.Trigger>
          </Tabs.List>
          <Tabs.Panel value="logs" className="p-3">
            <HostLogs host={host} logs={logs} />
          </Tabs.Panel>
          <Tabs.Panel value="console" className="p-3">
            <Console host={host} lines={lines} />
          </Tabs.Panel>
        </Tabs>
      </Card>
    </section>
  );
}
